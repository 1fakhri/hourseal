/**
 * Ruling R2: the permanent sample pack. One deliberate production seal of the India sample case (V3 Task 8, 15 Dec
 * 2026), so a judge can check a real seal in one click from the landing ("Check the sample seal"). A verify link is
 * public by design (anyone with it can check the pack), so its id is not a secret.
 */
export const SAMPLE_VERIFY_ID = "LS87ldnd5vB0UVtBxDic0g";

/**
 * The sample pack's two files, the exact bytes that were sealed (public/sample), offered on its verify page only, so a
 * judge can drop them and watch the seal hold. Size and SHA-256 are the sealed manifest's (get_public_pack); a unit test
 * checks the public copies against them.
 */
export const SAMPLE_FILES: ReadonlyArray<{ name: string; href: string; size: number; sha256: string }> = [
  { name: "receipt-1.png", href: "/sample/receipt-1.png", size: 76487, sha256: "59a2cea5dc7c6729b0d3a38261ca2909c0f344cc6e4b715fe05cca420d835b01" },
  { name: "chat-export-1.zip", href: "/sample/chat-export-1.zip", size: 976, sha256: "62e7c039eb17ea18ef9173b86f538d6c07ace400812f5d2aeb9edfd0ee3d1e69" },
];
