// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {ERC20Votes} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Votes} from "@openzeppelin/contracts/governance/utils/Votes.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {Nonces} from "@openzeppelin/contracts/utils/Nonces.sol";
import {IAlizeToken} from "../interfaces/IAlizeToken.sol";
import {ALZE_TOTAL_SUPPLY, ZeroAddressNotAllowed} from "../types/AlizeTypes.sol";

/**
 * @title Alize
 * @author Alize Chain
 * @notice Bounded-supply governance and utility ERC-20 token (ALZE) for the Alize Chain ecosystem.
 * @dev Total supply is strictly fixed at 50,000,000 ALZE minted once in the constructor.
 *      No post-deployment mint function and no MINTER_ROLE exist. Uses timestamp-based ERC-6372 clock
 *      for Phase 2 DAO Governor compatibility.
 */
contract Alize is ERC20, ERC20Burnable, ERC20Permit, ERC20Votes, AccessControl, IAlizeToken {
    /**
     * @notice Deploys the Alize token and mints the entire bounded supply once to `initialHolder`.
     * @param admin Address receiving `DEFAULT_ADMIN_ROLE` (Phase 1 multisig, transferable to DAO Timelock).
     * @param initialHolder Address receiving the full 50,000,000 ALZE initial supply.
     */
    constructor(
        address admin,
        address initialHolder
    ) ERC20("Alize", "ALZE") ERC20Permit("Alize") {
        if (admin == address(0) || initialHolder == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _mint(initialHolder, ALZE_TOTAL_SUPPLY);
    }

    /**
     * @inheritdoc IAlizeToken
     */
    function clock() public view override(Votes, IAlizeToken) returns (uint48) {
        return uint48(block.timestamp);
    }

    /**
     * @inheritdoc IAlizeToken
     */
    // solhint-disable-next-line func-name-mixedcase
    function CLOCK_MODE() public pure override(Votes, IAlizeToken) returns (string memory) {
        return "mode=timestamp";
    }

    /**
     * @notice Returns the current ERC-2612 permit nonce for `owner`.
     * @param owner Token holder address.
     * @return Current nonce value.
     */
    function nonces(address owner) public view override(ERC20Permit, Nonces, IERC20Permit) returns (uint256) {
        return super.nonces(owner);
    }

    /**
     * @notice Internal ERC-20 transfer hook updating vote checkpoints via ERC20Votes.
     * @param from Source address (address(0) for constructor mint).
     * @param to Destination address (address(0) for burn).
     * @param value Token amount transferred.
     */
    function _update(address from, address to, uint256 value) internal override(ERC20, ERC20Votes) {
        super._update(from, to, value);
    }
}
