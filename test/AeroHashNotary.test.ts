import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import { AeroHashNotary } from "../typechain-types";

const FEE_WEI = ethers.parseEther("0.0001");
const NAME = "asset.glb";

describe("AeroHashNotary", () => {
  async function deployFixture() {
    const [owner, alice, bob] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("AeroHashNotary");
    const contract = (await Factory.deploy(FEE_WEI, owner.address)) as unknown as AeroHashNotary;
    await contract.waitForDeployment();
    return { contract, owner, alice, bob };
  }

  function makeHash(seed: string): string {
    return ethers.keccak256(ethers.toUtf8Bytes(seed));
  }

  describe("notarize (happy path)", () => {
    it("mints a token, stores the record, and emits AssetNotarized", async () => {
      const { contract, alice } = await loadFixture(deployFixture);
      const assetHash = makeHash("3d-asset-1");

      const tx = await contract.connect(alice).notarize(assetHash, NAME, { value: FEE_WEI });
      const receipt = await tx.wait();
      const block = await ethers.provider.getBlock(receipt!.blockNumber);

      await expect(tx)
        .to.emit(contract, "AssetNotarized")
        .withArgs(alice.address, 1n, assetHash, NAME, block!.timestamp);

      expect(await contract.ownerOf(1n)).to.equal(alice.address);
      expect(await contract.balanceOf(alice.address)).to.equal(1n);
      expect(await contract.isHashRegistered(assetHash)).to.equal(true);

      const record = await contract.getRecord(1n);
      expect(record.assetHash).to.equal(assetHash);
      expect(record.creator).to.equal(alice.address);
      expect(record.timestamp).to.equal(BigInt(block!.timestamp));
      expect(record.name).to.equal(NAME);
    });
  });

  describe("notarize (edge cases)", () => {
    it("reverts when the same hash is notarized twice", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const assetHash = makeHash("duplicate-asset");

      await contract.connect(alice).notarize(assetHash, NAME, { value: FEE_WEI });

      await expect(
        contract.connect(bob).notarize(assetHash, "different-name.glb", { value: FEE_WEI }),
      )
        .to.be.revertedWithCustomError(contract, "HashAlreadyRegistered")
        .withArgs(assetHash);
    });

    it("reverts on underpayment and on overpayment", async () => {
      const { contract, alice } = await loadFixture(deployFixture);
      const assetHash = makeHash("fee-test");

      await expect(
        contract.connect(alice).notarize(assetHash, NAME, { value: FEE_WEI - 1n }),
      )
        .to.be.revertedWithCustomError(contract, "IncorrectFee")
        .withArgs(FEE_WEI - 1n, FEE_WEI);

      await expect(
        contract.connect(alice).notarize(assetHash, NAME, { value: FEE_WEI + 1n }),
      )
        .to.be.revertedWithCustomError(contract, "IncorrectFee")
        .withArgs(FEE_WEI + 1n, FEE_WEI);
    });

    it("reverts on empty name or names longer than 64 characters", async () => {
      const { contract, alice } = await loadFixture(deployFixture);

      await expect(
        contract.connect(alice).notarize(makeHash("empty-name"), "", { value: FEE_WEI }),
      ).to.be.revertedWithCustomError(contract, "NameEmpty");

      const longName = "a".repeat(65);
      await expect(
        contract.connect(alice).notarize(makeHash("long-name"), longName, { value: FEE_WEI }),
      )
        .to.be.revertedWithCustomError(contract, "NameTooLong")
        .withArgs(65n, 64n);
    });

    it("sanitizes JSON/SVG-unsafe characters in the stored name", async () => {
      const { contract, alice } = await loadFixture(deployFixture);
      const assetHash = makeHash("sanitize-test");
      const dirty = 'evil"<script>&\\';
      const clean = "evil___________"; // every special char replaced with `_`, length preserved
      // Recompute expected output (the test sanitizer should match contract behaviour):
      // " < s c r i p t > & \
      // each of `"`, `<`, `>`, `&`, `\\` becomes `_`; letters preserved
      // Actual expected: e v i l _ _ s c r i p t _ _ _ (length 15)
      const expected = dirty
        .split("")
        .map((c) =>
          c.charCodeAt(0) < 0x20 ||
          c.charCodeAt(0) > 0x7e ||
          ['"', "<", ">", "&", "\\"].includes(c)
            ? "_"
            : c,
        )
        .join("");

      await contract.connect(alice).notarize(assetHash, dirty, { value: FEE_WEI });
      const record = await contract.getRecord(1n);
      expect(record.name).to.equal(expected);
      // Silence unused-var lint: assert `clean` was the visual reference we built `expected` from.
      expect(clean.length).to.equal(expected.length);
    });
  });

  describe("withdraw", () => {
    it("reverts for a non-owner caller", async () => {
      const { contract, alice } = await loadFixture(deployFixture);
      await expect(contract.connect(alice).withdraw())
        .to.be.revertedWithCustomError(contract, "OwnableUnauthorizedAccount")
        .withArgs(alice.address);
    });

    it("transfers the full balance to the owner and emits FeeWithdrawn", async () => {
      const { contract, owner, alice, bob } = await loadFixture(deployFixture);

      await contract.connect(alice).notarize(makeHash("a"), NAME, { value: FEE_WEI });
      await contract.connect(bob).notarize(makeHash("b"), NAME, { value: FEE_WEI });

      const contractAddr = await contract.getAddress();
      expect(await ethers.provider.getBalance(contractAddr)).to.equal(FEE_WEI * 2n);

      await expect(contract.connect(owner).withdraw()).to.changeEtherBalances(
        [contract, owner],
        [-(FEE_WEI * 2n), FEE_WEI * 2n],
      );

      expect(await ethers.provider.getBalance(contractAddr)).to.equal(0n);

      await contract.connect(alice).notarize(makeHash("c"), NAME, { value: FEE_WEI });
      await expect(contract.connect(owner).withdraw())
        .to.emit(contract, "FeeWithdrawn")
        .withArgs(owner.address, FEE_WEI);
    });
  });

  describe("getRecord", () => {
    it("returns the correct record for an existing token and reverts for a nonexistent one", async () => {
      const { contract, alice } = await loadFixture(deployFixture);
      const assetHash = makeHash("retrieved-asset");

      await contract.connect(alice).notarize(assetHash, NAME, { value: FEE_WEI });

      const record = await contract.getRecord(1n);
      expect(record.assetHash).to.equal(assetHash);
      expect(record.creator).to.equal(alice.address);
      expect(record.timestamp).to.be.greaterThan(0n);
      expect(record.name).to.equal(NAME);

      await expect(contract.getRecord(999n))
        .to.be.revertedWithCustomError(contract, "ERC721NonexistentToken")
        .withArgs(999n);
    });
  });

  describe("tokenURI", () => {
    it("returns a base64 JSON data URI containing the name, hash, and an embedded SVG", async () => {
      const { contract, alice } = await loadFixture(deployFixture);
      const assetHash = makeHash("metadata-test");

      await contract.connect(alice).notarize(assetHash, NAME, { value: FEE_WEI });

      const uri = await contract.tokenURI(1n);
      expect(uri.startsWith("data:application/json;base64,")).to.equal(true);

      const jsonB64 = uri.slice("data:application/json;base64,".length);
      const json = JSON.parse(Buffer.from(jsonB64, "base64").toString("utf-8"));

      expect(json.name).to.equal(`${NAME} #1`);
      expect(json.image.startsWith("data:image/svg+xml;base64,")).to.equal(true);
      expect(Array.isArray(json.attributes)).to.equal(true);

      const hashAttr = json.attributes.find((a: { trait_type: string }) => a.trait_type === "Asset Hash");
      expect(hashAttr.value).to.equal(assetHash);

      const creatorAttr = json.attributes.find((a: { trait_type: string }) => a.trait_type === "Creator");
      expect(creatorAttr.value.toLowerCase()).to.equal(alice.address.toLowerCase());

      const svgB64 = json.image.slice("data:image/svg+xml;base64,".length);
      const svg = Buffer.from(svgB64, "base64").toString("utf-8");
      expect(svg).to.include("<svg");
      expect(svg).to.include("AEROHASH NOTARY");
      expect(svg).to.include(NAME);
    });
  });
});
