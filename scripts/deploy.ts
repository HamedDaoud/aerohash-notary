import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

async function main() {
  const feeWeiEnv = process.env.NOTARIZATION_FEE_WEI ?? "100000000000000";
  const feeWei = BigInt(feeWeiEnv);

  const [deployer] = await ethers.getSigners();
  const balance = await ethers.provider.getBalance(deployer.address);

  console.log("─────────────────────────────────────────────");
  console.log("AeroHash Notary — deployment");
  console.log("─────────────────────────────────────────────");
  console.log("Network:           ", network.name, `(chainId ${network.config.chainId})`);
  console.log("Deployer:          ", deployer.address);
  console.log("Deployer balance:  ", ethers.formatEther(balance), "ETH");
  console.log("Notarization fee:  ", ethers.formatEther(feeWei), "ETH");
  console.log("Initial owner:     ", deployer.address);
  console.log();

  const Factory = await ethers.getContractFactory("AeroHashNotary");
  console.log("Deploying...");
  const contract = await Factory.deploy(feeWei, deployer.address);
  const deployTx = contract.deploymentTransaction();
  console.log("Tx hash:           ", deployTx?.hash);

  await contract.waitForDeployment();
  const address = await contract.getAddress();
  console.log("Deployed at:       ", address);

  const deploymentInfo = {
    network: network.name,
    chainId: network.config.chainId,
    address,
    deployer: deployer.address,
    notarizationFeeWei: feeWei.toString(),
    deployTxHash: deployTx?.hash,
    deployedAt: new Date().toISOString(),
  };

  const deploymentsDir = path.join(__dirname, "..", "deployments");
  if (!fs.existsSync(deploymentsDir)) fs.mkdirSync(deploymentsDir, { recursive: true });
  const outFile = path.join(deploymentsDir, `${network.name}.json`);
  fs.writeFileSync(outFile, JSON.stringify(deploymentInfo, null, 2));
  console.log("Saved deployment:  ", outFile);

  if (network.name === "sepolia") {
    console.log();
    console.log("Next step — verify on Etherscan:");
    console.log(
      `  npx hardhat verify --network sepolia ${address} ${feeWei.toString()} ${deployer.address}`,
    );
  }
  console.log("─────────────────────────────────────────────");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
