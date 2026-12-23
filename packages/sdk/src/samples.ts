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
    { slug: "DAWNSWIM", coin: "CBFWHWMQKTOWTYKW3SOVCPXM3K4YWMZMIXODHFXOHGDPER6CEXMFXS7R" },
    { slug: "MOONRISE", coin: "CDGLYNA4MYHDT6X3KY4VMA2CUYDUUNLRDCV3VPSDCZB4JN2CSCXBL3BS" },
    { slug: "BUSWINDOW", coin: "CDWGC5EHBFNPUEY3PCMBJS7NKASRKXDUKFIGF7JK367U45S3APKLJVDP" },
    { slug: "PAPERBOATS", coin: "CCJ732MIBOVMVNEP6BSXCFMBE4DH5IEXWOAA6CWWACHKME64J6BYGHWW" },
    { slug: "LANTERNS", coin: "CD7FTK6CFGDX6K75KLDTHV2IXFWTQTHCPBGIEQU63AT7KA6XTJGYYWLX" },
    { slug: "PUDDLEDOG", coin: "CDUBGUPSM2Z3VO6R3E65ECFCSI4Y3URYKARDPAV5C6OCQYRKCPM2O3NI" },
    { slug: "WOKFIRE", coin: "CCHRGWLM2NB675O273HWEUYKPJAPQNJ3EVDPBWTK2BJM4E4TXYZ22CNI" },
    { slug: "TOASTCAT", coin: "CBE35JTZWIPREJOOUY3RX7ZFJATDROIWBYU2ZTCUPI7TVEKVQXQ5ZGJX" },
  ],
  raises: [1, 7],
};
