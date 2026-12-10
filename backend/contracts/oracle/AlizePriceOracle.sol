// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {IPriceOracle} from "../interfaces/IPriceOracle.sol";
import {ZeroAddressNotAllowed} from "../types/AlizeTypes.sol";

/**
 * @title AlizePriceOracle
 * @author Alize Chain
 * @notice Production Chainlink-compatible ALZE/EUR price oracle for the Alize Avalanche L1.
 * @dev Implements `IPriceOracle` with strict RBAC (`DEFAULT_ADMIN_ROLE` + `ORACLE_UPDATER_ROLE`),
 *      corridor bounds (`minPrice`..`maxPrice`), per-update step-change circuit breaker (`maxStepBps`),
 *      explicit heartbeat support to keep `updatedAt` fresh within `MembershipRegistry.maxOracleStaleness`,
 *      and an emergency pause switch that immediately halts downstream fiat-to-ALZE conversions.
 */
contract AlizePriceOracle is AccessControl, Pausable, IPriceOracle {
    /// @notice Role authorized to push routine price updates and freshness heartbeats.
    bytes32 public constant ORACLE_UPDATER_ROLE = keccak256("ORACLE_UPDATER_ROLE");

    /// @dev Basis points denominator (100% = 10,000 BPS).
    uint16 private constant BPS_DENOMINATOR = 10_000;

    /// @notice Snapshot of a historical oracle round.
    struct RoundData {
        int256 answer;
        uint256 startedAt;
        uint256 updatedAt;
    }

    /// @dev Fixed decimal precision of the price feed (typically 8, matching Chainlink EUR feeds).
    uint8 private immutable _decimals;

    /// @dev Latest round identifier (starts at 1 on deployment).
    uint80 private _latestRoundId;

    /// @dev Historical round data keyed by round ID.
    mapping(uint80 roundId => RoundData data) private _rounds;

    /// @notice Minimum accepted ALZE/EUR price (scaled by `decimals()`).
    int256 public minPrice;

    /// @notice Maximum accepted ALZE/EUR price (scaled by `decimals()`).
    int256 public maxPrice;

    /// @notice Maximum allowed percentage change per routine update in BPS (0 disables step check).
    uint16 public maxStepBps;

    /// @notice Emitted when the oracle price is updated (routine or emergency).
    event PriceUpdated(
        uint80 indexed roundId,
        int256 previousPrice,
        int256 newPrice,
        uint256 updatedAt,
        address indexed updater,
        bool emergency
    );

    /// @notice Emitted when an authorized updater refreshes `updatedAt` without changing the price.
    event HeartbeatRecorded(uint80 indexed roundId, int256 price, uint256 updatedAt, address indexed updater);

    /// @notice Emitted when corridor bounds or maximum step deviation are updated.
    event PriceBoundsUpdated(int256 minPrice, int256 maxPrice, uint16 maxStepBps);

    /// @notice Reverted when a proposed price is non-positive or outside `[minPrice, maxPrice]`.
    error PriceOutOfBounds(int256 price, int256 minPrice, int256 maxPrice);

    /// @notice Reverted when a routine update exceeds `maxStepBps` relative to the previous price.
    error PriceStepTooLarge(int256 previousPrice, int256 newPrice, uint16 maxStepBps);

    /// @notice Reverted when invalid corridor bounds or decimal precision are supplied.
    error InvalidOracleConfig();

    /// @notice Reverted when `latestRoundData()` is queried while the oracle is paused.
    error OraclePaused();

    /// @notice Reverted when querying a non-existent round ID.
    error RoundNotFound(uint80 roundId);

    /**
     * @notice Deploys the production ALZE/EUR price oracle with initial price and circuit breakers.
     * @param decimals_ Decimal precision (typically 8).
     * @param initialPrice_ Initial ALZE/EUR price scaled by `decimals_` (e.g. 25_000_000 = 0.25 EUR).
     * @param minPrice_ Minimum allowed ALZE/EUR price (e.g. 5_000_000 = 0.05 EUR).
     * @param maxPrice_ Maximum allowed ALZE/EUR price (e.g. 500_000_000 = 5.00 EUR).
     * @param maxStepBps_ Maximum single-update step deviation in BPS (e.g. 1500 = 15%).
     * @param admin Address granted `DEFAULT_ADMIN_ROLE` (Safe multisig in production).
     * @param initialUpdater Optional address granted `ORACLE_UPDATER_ROLE` (can be address(0)).
     */
    constructor(
        uint8 decimals_,
        int256 initialPrice_,
        int256 minPrice_,
        int256 maxPrice_,
        uint16 maxStepBps_,
        address admin,
        address initialUpdater
    ) {
        if (admin == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (decimals_ == 0 || decimals_ > 18 || minPrice_ <= 0 || maxPrice_ < minPrice_ || maxStepBps_ > BPS_DENOMINATOR) {
            revert InvalidOracleConfig();
        }
        if (initialPrice_ < minPrice_ || initialPrice_ > maxPrice_) {
            revert PriceOutOfBounds(initialPrice_, minPrice_, maxPrice_);
        }

        _decimals = decimals_;
        minPrice = minPrice_;
        maxPrice = maxPrice_;
        maxStepBps = maxStepBps_;

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ORACLE_UPDATER_ROLE, admin);
        if (initialUpdater != address(0) && initialUpdater != admin) {
            _grantRole(ORACLE_UPDATER_ROLE, initialUpdater);
        }

        _latestRoundId = 1;
        _rounds[1] = RoundData({answer: initialPrice_, startedAt: block.timestamp, updatedAt: block.timestamp});

        emit PriceBoundsUpdated(minPrice_, maxPrice_, maxStepBps_);
        emit PriceUpdated(1, 0, initialPrice_, block.timestamp, msg.sender, false);
    }

    /**
     * @notice Pushes a new ALZE/EUR price subject to corridor bounds and step-change circuit breaker.
     * @param newPrice New ALZE/EUR price scaled by `decimals()`.
     */
    function updatePrice(int256 newPrice) external onlyRole(ORACLE_UPDATER_ROLE) whenNotPaused {
        if (newPrice < minPrice || newPrice > maxPrice) {
            revert PriceOutOfBounds(newPrice, minPrice, maxPrice);
        }

        int256 prevPrice = _rounds[_latestRoundId].answer;
        if (maxStepBps > 0 && prevPrice > 0) {
            uint256 prevU = uint256(prevPrice);
            uint256 nextU = uint256(newPrice);
            uint256 diff = nextU > prevU ? nextU - prevU : prevU - nextU;
            if ((diff * BPS_DENOMINATOR) / prevU > maxStepBps) {
                revert PriceStepTooLarge(prevPrice, newPrice, maxStepBps);
            }
        }

        uint80 nextRound = _latestRoundId + 1;
        _latestRoundId = nextRound;
        _rounds[nextRound] = RoundData({answer: newPrice, startedAt: block.timestamp, updatedAt: block.timestamp});

        emit PriceUpdated(nextRound, prevPrice, newPrice, block.timestamp, msg.sender, false);
    }

    /**
     * @notice Refreshes `updatedAt` to `block.timestamp` without changing the price.
     * @dev Used by the automated keeper cron to keep the feed fresh within `maxOracleStaleness` (3600 s)
     *      when the market price has not moved.
     */
    function heartbeat() external onlyRole(ORACLE_UPDATER_ROLE) whenNotPaused {
        RoundData storage latest = _rounds[_latestRoundId];
        latest.updatedAt = block.timestamp;
        emit HeartbeatRecorded(_latestRoundId, latest.answer, block.timestamp, msg.sender);
    }

    /**
     * @notice Emergency governance override allowing `DEFAULT_ADMIN_ROLE` to set a price beyond `maxStepBps`.
     * @dev Still enforces `[minPrice, maxPrice]` corridor (update bounds first if the corridor itself must move).
     * @param newPrice New ALZE/EUR price scaled by `decimals()`.
     */
    function emergencySetPrice(int256 newPrice) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newPrice < minPrice || newPrice > maxPrice) {
            revert PriceOutOfBounds(newPrice, minPrice, maxPrice);
        }

        int256 prevPrice = _rounds[_latestRoundId].answer;
        uint80 nextRound = _latestRoundId + 1;
        _latestRoundId = nextRound;
        _rounds[nextRound] = RoundData({answer: newPrice, startedAt: block.timestamp, updatedAt: block.timestamp});

        emit PriceUpdated(nextRound, prevPrice, newPrice, block.timestamp, msg.sender, true);
    }

    /**
     * @notice Updates the price corridor and maximum per-update step deviation. Restricted to `DEFAULT_ADMIN_ROLE`.
     * @param minPrice_ New minimum ALZE/EUR price.
     * @param maxPrice_ New maximum ALZE/EUR price.
     * @param maxStepBps_ New maximum single-update deviation in BPS (0 disables step check).
     */
    function setPriceBounds(
        int256 minPrice_,
        int256 maxPrice_,
        uint16 maxStepBps_
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (minPrice_ <= 0 || maxPrice_ < minPrice_ || maxStepBps_ > BPS_DENOMINATOR) {
            revert InvalidOracleConfig();
        }
        minPrice = minPrice_;
        maxPrice = maxPrice_;
        maxStepBps = maxStepBps_;
        emit PriceBoundsUpdated(minPrice_, maxPrice_, maxStepBps_);
    }

    /**
     * @notice Pauses oracle reads and writes, immediately halting fiat-to-ALZE conversions.
     */
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    /**
     * @notice Resumes oracle reads and writes after an incident.
     */
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    /**
     * @inheritdoc IPriceOracle
     */
    function decimals() external view returns (uint8) {
        return _decimals;
    }

    /**
     * @inheritdoc IPriceOracle
     */
    function latestRoundData()
        external
        view
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        )
    {
        if (paused()) {
            revert OraclePaused();
        }
        roundId = _latestRoundId;
        RoundData storage r = _rounds[roundId];
        return (roundId, r.answer, r.startedAt, r.updatedAt, roundId);
    }

    /**
     * @notice Returns historical data for a specific round ID (Chainlink AggregatorV3 compatibility).
     * @param roundId_ Round identifier to query.
     */
    function getRoundData(
        uint80 roundId_
    )
        external
        view
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        )
    {
        if (roundId_ == 0 || roundId_ > _latestRoundId) {
            revert RoundNotFound(roundId_);
        }
        RoundData storage r = _rounds[roundId_];
        return (roundId_, r.answer, r.startedAt, r.updatedAt, roundId_);
    }

    /**
     * @notice Returns the latest round identifier.
     */
    function latestRoundId() external view returns (uint80) {
        return _latestRoundId;
    }
}
