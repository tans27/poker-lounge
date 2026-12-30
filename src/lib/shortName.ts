/**
 * A name for the small seats: when it is too long, the first words become initials, so
 * the last word stays readable ("Lê Đăng Trung Anh" -> "L.Đ.Trung Anh"). In Vietnamese
 * that is the name people use.
 */
export function shortName(name: string, max = 14): string {
  const words = name.trim().split(/\s+/);
  let initials = "";
  let text = words.join(" ");
  while (text.length > max && words.length > 1) {
    initials += `${[...words.shift()!][0]}.`;
    text = initials + words.join(" ");
  }
  return text;
}
