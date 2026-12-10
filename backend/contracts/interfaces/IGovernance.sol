// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/**
 * @title IGovernance
 * @author Alize Chain
 * @notice Phase 2 Governance interface placeholder defining DAO vote weight and eligibility queries.
 * @dev Implementation is intentionally deferred to Phase 2 (Governor + Timelock). Phase 1 contracts already
 *      expose all required state views (`stakedOf`, `ownStakedOf`, `soutienCountOf`, `getIrcScore`, `getGenerosityBonusBps`).
 */
interface IGovernance {
    /**
     * @notice Emitted when Phase 2 governance inspects or records a proposal threshold check.
     * @param proposalId Proposal identifier.
     * @param proposer Proposer address.
     */
    event GovernanceProposalQueued(uint256 indexed proposalId, address indexed proposer);

    /**
     * @notice Returns whether `account` currently satisfies Phase 2 voting eligibility rules.
     * @param account Member address.
     * @return True if eligible to vote.
     */
    function canVote(address account) external view returns (bool);

    /**
     * @notice Returns the IRC-weighted voting power of `account` including generosity bonus.
     * @param account Member address.
     * @return Effective voting power.
     */
    function getVotingPower(address account) external view returns (uint256);

    /**
     * @notice Returns the Phase 2 Timelock controller address scheduled to assume admin roles.
     * @return Timelock address.
     */
    function timelock() external view returns (address);
}
