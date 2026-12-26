// Satu commit Firestore dibatasi 500 tulisan dan 10 MB, jadi data dipecah menurut jumlah dan ukuran.
export function chunkEntries(entries, maxDocs = 400, maxChars = 4_000_000) {
  const groups = [];
  let group = [], size = 0;
  for (const entry of entries) {
    const n = JSON.stringify(entry[1]).length;
    if (group.length && (group.length >= maxDocs || size + n > maxChars)) {
      groups.push(group);
      group = [];
      size = 0;
    }
    group.push(entry);
    size += n;
  }
  if (group.length) groups.push(group);
  return groups;
}
