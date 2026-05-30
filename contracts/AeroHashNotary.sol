// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";

/// @title  AeroHash Notary
/// @author Hamed Daoud
/// @notice Registers SHA-256 hashes of digital assets as ERC721 NFTs to
///         establish immutable, on-chain proofs of authorship.
/// @dev    Each registration mints a unique ERC721 token whose on-chain
///         record is the (hash, creator, timestamp, name) tuple. The
///         `tokenURI` is generated entirely on-chain as a base64 data URI
///         with an embedded SVG image and JSON metadata — no external
///         storage (IPFS, server) is required.
contract AeroHashNotary is ERC721, Ownable, ReentrancyGuard {
    struct AssetRecord {
        bytes32 assetHash;
        address creator;
        uint64 timestamp;
        string name;
    }

    uint256 public immutable notarizationFee;
    string public constant VERSION = "1.1.0";
    uint256 private constant MAX_NAME_LENGTH = 64;

    uint256 private _nextTokenId;
    mapping(bytes32 => bool) private _hashRegistered;
    mapping(uint256 => AssetRecord) private _records;

    event AssetNotarized(
        address indexed creator,
        uint256 indexed tokenId,
        bytes32 indexed assetHash,
        string name,
        uint256 timestamp
    );
    event FeeWithdrawn(address indexed to, uint256 amount);

    error HashAlreadyRegistered(bytes32 assetHash);
    error IncorrectFee(uint256 sent, uint256 required);
    error NotAssetOwner(uint256 tokenId, address caller);
    error WithdrawFailed();
    error NoFundsToWithdraw();
    error NameEmpty();
    error NameTooLong(uint256 length, uint256 maxLength);

    modifier onlyAssetOwner(uint256 tokenId) {
        if (ownerOf(tokenId) != msg.sender) {
            revert NotAssetOwner(tokenId, msg.sender);
        }
        _;
    }

    constructor(uint256 _notarizationFee, address _initialOwner)
        ERC721("AeroHash Asset", "AHA")
        Ownable(_initialOwner)
    {
        notarizationFee = _notarizationFee;
        _nextTokenId = 1;
    }

    /// @notice Mint a new notarization token for the given asset hash and display name.
    /// @param  assetHash The SHA-256 hash of the asset to notarize.
    /// @param  name      Human-readable display name (typically the file name);
    ///                   non-printable and JSON-unsafe characters are replaced with `_`.
    /// @return tokenId   The ID of the newly minted ERC721 token.
    function notarize(bytes32 assetHash, string calldata name)
        external
        payable
        nonReentrant
        returns (uint256 tokenId)
    {
        if (msg.value != notarizationFee) {
            revert IncorrectFee(msg.value, notarizationFee);
        }
        if (_hashRegistered[assetHash]) {
            revert HashAlreadyRegistered(assetHash);
        }

        bytes memory nameBytes = bytes(name);
        if (nameBytes.length == 0) revert NameEmpty();
        if (nameBytes.length > MAX_NAME_LENGTH) {
            revert NameTooLong(nameBytes.length, MAX_NAME_LENGTH);
        }

        string memory safeName = _sanitize(nameBytes);

        tokenId = _nextTokenId;
        unchecked {
            _nextTokenId = tokenId + 1;
        }

        _hashRegistered[assetHash] = true;
        _records[tokenId] = AssetRecord({
            assetHash: assetHash,
            creator: msg.sender,
            timestamp: uint64(block.timestamp),
            name: safeName
        });

        _safeMint(msg.sender, tokenId);

        emit AssetNotarized(msg.sender, tokenId, assetHash, safeName, block.timestamp);
    }

    function withdraw() external onlyOwner nonReentrant {
        uint256 balance = address(this).balance;
        if (balance == 0) revert NoFundsToWithdraw();

        (bool ok, ) = payable(owner()).call{value: balance}("");
        if (!ok) revert WithdrawFailed();

        emit FeeWithdrawn(owner(), balance);
    }

    function getRecord(uint256 tokenId)
        external
        view
        returns (AssetRecord memory record)
    {
        _requireOwned(tokenId);
        record = _records[tokenId];
    }

    function isHashRegistered(bytes32 assetHash) external view returns (bool) {
        return _hashRegistered[assetHash];
    }

    function nextTokenId() external view returns (uint256) {
        return _nextTokenId;
    }

    /// @notice Return a fully on-chain `data:application/json;base64,...` URI
    ///         containing metadata and a generated SVG image for the token.
    function tokenURI(uint256 tokenId)
        public
        view
        override
        returns (string memory)
    {
        _requireOwned(tokenId);
        AssetRecord memory r = _records[tokenId];

        string memory tokenIdStr = Strings.toString(tokenId);
        string memory hashHex = Strings.toHexString(uint256(r.assetHash), 32);
        string memory creatorHex = Strings.toHexString(r.creator);
        string memory timestampStr = Strings.toString(r.timestamp);

        string memory imageURI = string.concat(
            "data:image/svg+xml;base64,",
            Base64.encode(bytes(_buildSVG(tokenIdStr, r.name, hashHex, timestampStr)))
        );

        bytes memory json = abi.encodePacked(
            '{"name":"', r.name, ' #', tokenIdStr,
            '","description":"AeroHash Notary on-chain proof of authorship. The (SHA-256 hash, creator, timestamp) triple is permanently recorded.","image":"',
            imageURI,
            '","attributes":[',
                '{"trait_type":"Asset Hash","value":"', hashHex, '"},',
                '{"trait_type":"Creator","value":"', creatorHex, '"},',
                '{"trait_type":"Timestamp","display_type":"date","value":', timestampStr, '}',
            ']}'
        );

        return string.concat("data:application/json;base64,", Base64.encode(json));
    }

    /// @dev Replace any byte outside printable ASCII or any JSON/SVG-unsafe
    ///      character with `_`. Caller is responsible for length checks.
    function _sanitize(bytes memory b) internal pure returns (string memory) {
        bytes memory out = new bytes(b.length);
        for (uint256 i = 0; i < b.length; i++) {
            bytes1 c = b[i];
            uint8 v = uint8(c);
            if (
                v < 0x20 ||
                v > 0x7e ||
                c == '"' ||
                c == "<" ||
                c == ">" ||
                c == "&" ||
                c == "\\"
            ) {
                out[i] = "_";
            } else {
                out[i] = c;
            }
        }
        return string(out);
    }

    /// @dev Generate the SVG image for a token. Splits the 64-char hex hash
    ///      across two lines so it remains readable in the standard 400x400 viewBox.
    function _buildSVG(
        string memory tokenIdStr,
        string memory name,
        string memory hashHex,
        string memory timestampStr
    ) internal pure returns (string memory) {
        bytes memory hexBytes = bytes(hashHex); // 66 chars: "0x" + 64 hex
        bytes memory line1 = new bytes(34); // "0x" + 32 hex chars
        bytes memory line2 = new bytes(32); // last 32 hex chars
        for (uint256 i = 0; i < 34; i++) line1[i] = hexBytes[i];
        for (uint256 i = 0; i < 32; i++) line2[i] = hexBytes[34 + i];

        return string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">',
            '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">',
                '<stop offset="0" stop-color="#1c2342"/>',
                '<stop offset="1" stop-color="#0b1020"/>',
            '</linearGradient></defs>',
            '<rect width="400" height="400" fill="url(#g)"/>',
            '<rect x="14" y="14" width="372" height="372" fill="none" stroke="#2a3258" stroke-width="1.5" rx="14"/>',
            '<text x="36" y="60" fill="#6c8cff" font-family="monospace" font-size="11" letter-spacing="3">AEROHASH NOTARY</text>',
            '<text x="36" y="130" fill="#e7ebf5" font-family="monospace" font-size="44">#', tokenIdStr, '</text>',
            '<text x="36" y="180" fill="#8d97b2" font-family="monospace" font-size="13">', name, '</text>',
            '<text x="36" y="280" fill="#6c8cff" font-family="monospace" font-size="9" letter-spacing="1.5">SHA-256</text>',
            '<text x="36" y="304" fill="#e7ebf5" font-family="monospace" font-size="11">', string(line1), '</text>',
            '<text x="50" y="322" fill="#e7ebf5" font-family="monospace" font-size="11">', string(line2), '</text>',
            '<text x="36" y="368" fill="#8d97b2" font-family="monospace" font-size="9">UNIX ', timestampStr, '</text>',
            '</svg>'
        );
    }
}
