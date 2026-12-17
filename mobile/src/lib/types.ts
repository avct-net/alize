import type { Address, Hex } from "viem";
import type { SelectedLocation } from "./geo";
import type { MemberTypeId } from "./memberTypes";

export type AuthMethod = "email" | "google" | "apple";
export type AccountKind = "smart_account";

export interface AuthSession {
  authMethod: AuthMethod;
  accountKind: AccountKind;
  address: Address;
  email?: string;
  displayName?: string;
}

export interface StoredMembership {
  memberAddress: Address;
  walletAddress: Address;
  cardId: string;
  memberType: MemberTypeId;
  name: string;
  sigle: string;
  avatarUrl?: string;
  location: SelectedLocation;
  mode: "onchain" | "poc_simulated";
  isActive?: boolean;
  txHash?: Hex;
  paymentRef?: Hex;
  boostBeneficiaryName?: string;
  donationShareBps?: number;
  createdAt: string;
}

export interface PublicActorRecord {
  id: string;
  address: Address;
  cardId?: string;
  memberType: MemberTypeId;
  name: string;
  sigle: string;
  countryCode: string;
  departmentCode: string;
  departmentName: string;
  regionName: string;
  postalCode: string;
  communeName: string;
  coordinates: [number, number] | null;
  images: string[];
  description?: string;
  isBoostable: boolean;
  isActive?: boolean;
  validatedBy?: Address;
  validatedAt?: string;
  activationTxHash?: Hex;
  createdAt: string;
}

export interface EnrichedActor extends PublicActorRecord {
  distanceKm: number | null;
  sameDepartment: boolean;
  sameCountry: boolean;
}
