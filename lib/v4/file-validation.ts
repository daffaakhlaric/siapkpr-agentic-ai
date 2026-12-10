export function validFileSignature(bytes: Uint8Array, mime: string) {
  const starts = (values: number[]) => values.every((v, i) => bytes[i] === v);
  if (mime === "application/pdf") return starts([0x25, 0x50, 0x44, 0x46, 0x2d]);
  if (mime === "image/png") return starts([137, 80, 78, 71, 13, 10, 26, 10]);
  if (mime === "image/jpeg") return starts([255, 216, 255]);
  if (mime === "image/webp")
    return (
      starts([82, 73, 70, 70]) &&
      [87, 69, 66, 80].every((v, i) => bytes[i + 8] === v)
    );
  return false;
}
