// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IGenerosityIndex} from "../interfaces/IGenerosityIndex.sol";
import {
    BPS_DENOMINATOR,
    DAO_ROLE,
    RECORDER_ROLE,
    UnauthorizedCaller,
    ZeroAddressNotAllowed
} from "../types/AlizeTypes.sol";

/**
 * @title GenerosityIndex
 * @author Alize Chain
 * @notice Isolated, DAO-governable convex generosity bonus engine extracted from ResilienceIndex.
 * @dev Tracks O(1) patron engaged capital, reciprocal donation neutralization (anti-loop),
 *      and top-beneficiary diversity caps.
 */
contract GenerosityIndex is AccessControl, IGenerosityIndex {
    /// @notice Convex generosity bonus factor K in BPS (default 5,000 = +50% max before cap).
    uint256 public generosityFactorK = 5_000;

    /// @notice Maximum generosity bonus cap in BPS (default 5,000 = +50%).
    uint16 public generosityBonusCapBps = 5_000;

    /// @notice Maximum single-beneficiary share of engaged capital counted toward generosity bonus (default 5,000 = 50%).
    uint16 public maxBeneficiaryShareBps = 5_000;

    mapping(address patron => uint256) private _patronEngaged;
    mapping(address patron => uint256) private _totalDonatedGiven;
    mapping(address beneficiary => uint256) private _totalDonatedReceived;
    mapping(address patron => uint256) private _mutualNeutralized;
    mapping(address patron => mapping(address beneficiary => uint256)) private _donatedPair;
    mapping(address patron => address) private _topBeneficiary;

    modifier onlyRecorder() {
        _checkRecorder();
        _;
    }

    function _checkRecorder() private view {
        if (!hasRole(RECORDER_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
    }

    constructor(address admin, address daoGovernor) {
        if (admin == address(0) || daoGovernor == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(DAO_ROLE, daoGovernor);
    }

    /**
     * @inheritdoc IGenerosityIndex
     */
    function recordEngagedDelta(address member, uint256 amount, bool isAdd) external onlyRecorder {
        if (isAdd) {
            _patronEngaged[member] += amount;
        } else {
            uint256 cur = _patronEngaged[member];
            _patronEngaged[member] = cur > amount ? cur - amount : 0;
        }
    }

    /**
     * @inheritdoc IGenerosityIndex
     */
    function recordDonation(address patron, address beneficiary, uint256 donatedAmount) external onlyRecorder {
        if (donatedAmount == 0) {
            return;
        }

        uint256 oldPatronToBen = _donatedPair[patron][beneficiary];
        uint256 benToPatron = _donatedPair[beneficiary][patron];
        uint256 newPatronToBen = oldPatronToBen + donatedAmount;

        uint256 prevMutual = oldPatronToBen < benToPatron ? oldPatronToBen : benToPatron;
        uint256 newMutual = newPatronToBen < benToPatron ? newPatronToBen : benToPatron;
        uint256 deltaMutual = newMutual - prevMutual;

        _donatedPair[patron][beneficiary] = newPatronToBen;
        _totalDonatedGiven[patron] += donatedAmount;
        _totalDonatedReceived[beneficiary] += donatedAmount;

        if (deltaMutual > 0) {
            _mutualNeutralized[patron] += deltaMutual;
            _mutualNeutralized[beneficiary] += deltaMutual;
        }

        address currentTop = _topBeneficiary[patron];
        if (currentTop == address(0) || newPatronToBen > _donatedPair[patron][currentTop]) {
            _topBeneficiary[patron] = beneficiary;
        }
    }

    /**
     * @inheritdoc IGenerosityIndex
     */
    function setGenerosityParams(
        uint256 factorK,
        uint16 bonusCapBps,
        uint16 maxBeneficiaryShareBps_
    ) external {
        if (
            !hasRole(DEFAULT_ADMIN_ROLE, msg.sender) &&
            !hasRole(DAO_ROLE, msg.sender) &&
            !hasRole(RECORDER_ROLE, msg.sender)
        ) {
            revert UnauthorizedCaller(msg.sender);
        }
        generosityFactorK = factorK;
        generosityBonusCapBps = bonusCapBps;
        maxBeneficiaryShareBps = maxBeneficiaryShareBps_;
        emit GenerosityParamsUpdated(factorK, bonusCapBps, maxBeneficiaryShareBps_);
    }

    /**
     * @inheritdoc IGenerosityIndex
     */
    function getGenerosityBonusBps(address patron) external view returns (uint256) {
        uint256 engaged = _patronEngaged[patron];
        if (engaged == 0) {
            return 0;
        }

        uint256 given = _totalDonatedGiven[patron];
        uint256 received = _totalDonatedReceived[patron];
        if (given <= received) {
            return 0;
        }
        uint256 netDonations = given - received;

        uint256 mutual = _mutualNeutralized[patron];
        if (given > mutual) {
            uint256 nonMutualGiven = given - mutual;
            if (nonMutualGiven < netDonations) {
                netDonations = nonMutualGiven;
            }
        } else {
            return 0;
        }

        address topBen = _topBeneficiary[patron];
        if (topBen != address(0) && maxBeneficiaryShareBps < BPS_DENOMINATOR) {
            uint256 rawPair = _donatedPair[patron][topBen];
            uint256 revPair = _donatedPair[topBen][patron];
            uint256 netPair = rawPair > revPair ? rawPair - revPair : 0;
            uint256 pairCap = (engaged * maxBeneficiaryShareBps) / BPS_DENOMINATOR;
            if (netPair > pairCap) {
                uint256 excess = netPair - pairCap;
                netDonations = netDonations > excess ? netDonations - excess : 0;
            }
        }

        if (netDonations == 0) {
            return 0;
        }
        if (netDonations > engaged) {
            netDonations = engaged;
        }

        uint256 ratioBps = (netDonations * BPS_DENOMINATOR) / engaged;
        uint256 bonus = (generosityFactorK * ratioBps * ratioBps) /
            (uint256(BPS_DENOMINATOR) * uint256(BPS_DENOMINATOR));

        if (bonus > generosityBonusCapBps) {
            return generosityBonusCapBps;
        }
        return bonus;
    }

    /**
     * @inheritdoc IGenerosityIndex
     */
    function getNetDonationsOf(address patron) external view returns (uint256) {
        uint256 given = _totalDonatedGiven[patron];
        uint256 received = _totalDonatedReceived[patron];
        return given > received ? given - received : 0;
    }
}
