// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {IPriceOracle} from "../interfaces/IPriceOracle.sol";

/**
 * @title MockPriceOracle
 * @author Alize Chain
 * @notice Test-only Chainlink-compatible ALZE/EUR oracle mock for deterministic Hardhat testing.
 */
contract MockPriceOracle is IPriceOracle {
    /// @dev Configured price decimal precision.
    uint8 private immutable _decimals;

    /// @dev Latest mocked ALZE/EUR price answer.
    int256 private _answer;

    /// @dev Latest mocked update timestamp.
    uint256 private _updatedAt;

    /// @dev Latest mocked round ID.
    uint80 private _roundId = 1;

    /**
     * @notice Deploys the mock oracle with an initial price and decimal precision.
     * @param decimals_ Price decimals (typically 8).
     * @param initialAnswer Initial ALZE/EUR price scaled by `decimals_`.
     */
    constructor(uint8 decimals_, int256 initialAnswer) {
        _decimals = decimals_;
        _answer = initialAnswer;
        _updatedAt = block.timestamp;
    }

    /**
     * @notice Updates the mocked price and sets updatedAt to current block timestamp.
     * @param newAnswer New ALZE/EUR price answer.
     */
    function setPrice(int256 newAnswer) external {
        _answer = newAnswer;
        _updatedAt = block.timestamp;
        _roundId += 1;
    }

    /**
     * @notice Updates the mocked price with an explicit timestamp (for staleness testing).
     * @param newAnswer New ALZE/EUR price answer.
     * @param updatedAt_ Explicit update timestamp.
     */
    function setPriceWithTimestamp(int256 newAnswer, uint256 updatedAt_) external {
        _answer = newAnswer;
        _updatedAt = updatedAt_;
        _roundId += 1;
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
        return (_roundId, _answer, _updatedAt, _updatedAt, _roundId);
    }
}
