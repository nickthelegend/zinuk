/**
 * The labelled samples a clean clone shows: accounts we run and the coins they
 * launched on testnet. Written by scripts/seed-samples.ts; the same data with
 * every transaction hash is in deployments/samples.json.
 */
import type { SampleAccount } from "./labels.js";

export const SAMPLES: { accounts: SampleAccount[]; coins: { slug: string; coin: string }[]; raises: number[] } = {
  
  accounts: [
    { address: "GAGWOEZSZVQ4L6B7ITPIHNBO4XX2YT5GXAXEHLMDS37AZV6GCS47XGS6", name: "Cat", animal: "cat" },
    { address: "GAGFN62BUIHWCBHXJT6JY5XYXGH4GJFXNIPM5AWRYQX75O7TBLC7XU7T", name: "Fox", animal: "fox" },
    { address: "GDNC75LPC7PFANJXH5EIQWIY2JQKSWOA777GZMCCWFPDHANZ4E7Z7QZG", name: "Bunny", animal: "bunny" },
    { address: "GCJJSNAR4FQHHEBF6NLQ4PZISY4OGPXY2J77DKTKJ6RG4RFQEHGYB5U2", name: "Duck", animal: "duck" },
    { address: "GDBVHPR34Q7DKI3TUV5NVWULKWO2CCB5ZNNHVILMO4WX36VQYXBEZUGU", name: "Owl", animal: "owl" },
  ],
  coins: [
    { slug: "DAWNSWIM", coin: "CDR45MSONSFPKPDAJQZ5DZQA4XDHARVZ77YR7ZC3PT2D5GLDJWAL52KQ" },
    { slug: "MOONRISE", coin: "CC3AXXDBELUFD2B7VMTHQVUWP2RXDFFMXBKY4J5WHNGMYXZYVH5ZFLSH" },
    { slug: "BUSWINDOW", coin: "CDB63CDMLOK6IJINX3LB4XKGZERNALBDKQPVLJYZOVKOLIJSIE5RSROP" },
    { slug: "PAPERBOATS", coin: "CCWIW4NLYQWIMYZMU4K2MPIFKVBKFTKI5VJ24K3OUIENJVYPK5O76DGW" },
    { slug: "LANTERNS", coin: "CA2M372QADQPTKEJSYVTV6FWNRKMJZ2ZIW5VH3FDYIK5TXGK4HT4AOUW" },
    { slug: "PUDDLEDOG", coin: "CAMW4CXF7AEATIQITUHPELTOHDD5JYXGVECC26GXQDTSNUUPIA37LFGS" },
    { slug: "WOKFIRE", coin: "CCHX7GEN4JUI7DBQVW2S54ITWMBGOV6OPFIWP64XPDA723J7V3UKPG7F" },
    { slug: "TOASTCAT", coin: "CB7Q6C6URQ2T32HDCGZVRVWRJCIJM7UUF7C4T26H5HZYHOAKA5Q3CZG4" },
  ],
  raises: [14, 15],
};
