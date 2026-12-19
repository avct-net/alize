import hardhatToolboxMochaEthersPlugin from "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import { configVariable, defineConfig } from "hardhat/config";

const sharedSoliditySettings = {
  evmVersion: "cancun",
  viaIR: false,
  optimizer: {
    enabled: true,
    runs: 200,
  },
  outputSelection: {
    "*": {
      "*": ["storageLayout"],
    },
  },
};

export default defineConfig({
  plugins: [hardhatToolboxMochaEthersPlugin],
  solidity: {
    profiles: {
      default: {
        version: "0.8.34",
        settings: sharedSoliditySettings,
      },
      production: {
        version: "0.8.34",
        settings: sharedSoliditySettings,
      },
    },
  },
  networks: {
    hardhatMainnet: {
      type: "edr-simulated",
      chainType: "l1",
    },
    hardhatOp: {
      type: "edr-simulated",
      chainType: "op",
    },
    sepolia: {
      type: "http",
      chainType: "l1",
      url: configVariable("SEPOLIA_RPC_URL"),
      accounts: [configVariable("SEPOLIA_PRIVATE_KEY")],
    },
    avalanche: {
      type: "http",
      chainType: "l1",
      url: configVariable("AVALANCHE_RPC_URL"),
      accounts: [configVariable("AVALANCHE_PRIVATE_KEY")],
    },
    // L1 Avalanche PoA
    alize: {
      type: "http",
      chainType: "l1",
      url: configVariable("ALIZE_RPC_URL"),
      accounts: [configVariable("ALIZE_PRIVATE_KEY")],
    },
  },
  // Gestion seuil vitesse test
  // jaune entre 250 et 500 ms, rouge > 500 ms
  test: {
    mocha: {
      slow: 500,
    },
  },
});
