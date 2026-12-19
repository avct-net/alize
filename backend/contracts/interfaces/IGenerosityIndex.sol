// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/**
 * @title IGenerosityIndex
 * @author Alize Chain
 * @notice Isolated DAO-governable module tracking engaged capital, reciprocal donation neutralization,
 *         single-beneficiary diversity caps, and the convex generosity bonus in BPS.
 */
interface IGenerosityIndex {
    event GenerosityParamsUpdated(uint256 factorK, uint16 bonusCapBps, uint16 maxBeneficiaryShareBps);

    function generosityFactorK() external view returns (uint256);

    function generosityBonusCapBps() external view returns (uint16);

    function maxBeneficiaryShareBps() external view returns (uint16);

    function recordEngagedDelta(address member, uint256 amount, bool isAdd) external;

    function recordDonation(address patron, address beneficiary, uint256 donatedAmount) external;

    function setGenerosityParams(uint256 factorK, uint16 bonusCapBps, uint16 maxBeneficiaryShareBps_) external;

    function getGenerosityBonusBps(address patron) external view returns (uint256);

    function getNetDonationsOf(address patron) external view returns (uint256);
}
