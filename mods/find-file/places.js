const all = (words, text) => {
  const low = text.toLowerCase();
  return words.every((word) => low.includes(word));
};
const urgency = (status) => (status === "blocked" ? 0 : status ? 1 : 2);

export function tabs(spaces, agents, words) {
  return [...spaces].sort((a, b) => urgency(a.status) - urgency(b.status)).flatMap((space) => space.tabs.map((tab) => {
    const who = agents.filter((agent) => agent.tab === tab.id).map((agent) => agent.program?.name ?? "agent").join(" · ");
    return { kind: "tab", id: tab.id, name: tab.name, space: space.name, who, status: tab.status ?? null, here: Boolean(space.active && tab.active) };
  })).filter((row) => all(words, `${row.space} ${row.name} ${row.who}`));
}

export function fresh(machines, words) {
  return [
    { kind: "new-tab", id: "new-tab", name: "New tab" },
    { kind: "new-space", id: "new-space", name: "New space", machine: "" },
    ...machines.map((machine) => ({ kind: "new-space", id: `new-space ${machine}`, name: `New space on ${machine}`, machine })),
  ].filter((row) => all(words, row.name));
}

const section = (title, rows) => (rows.length ? [{ kind: "head", id: `head ${title}`, name: title }, ...rows] : []);

export function arrange(words, tabRows, freshRows, fileRows) {
  const files = section("Files", fileRows), make = section("New", freshRows);
  return [...section("Tabs", tabRows), ...(words.length ? [...files, ...make] : [...make, ...files])];
}

export function step(rows, at, by) {
  for (let i = 1; i <= rows.length; i++) {
    const next = (((at + by * i) % rows.length) + rows.length) % rows.length;
    if (rows[next].kind !== "head") return next;
  }
  return -1;
}

export function trail(node, mod) {
  if (node?.content?.mod === mod) return [node];
  for (const child of node?.children ?? []) {
    const rest = trail(child, mod);
    if (rest) return [node, ...rest];
  }
  return null;
}

export function onScreen(steps) {
  return Boolean(steps) && steps.every((node, i) => {
    if (node.hidden) return false;
    if (node.type !== "stack") return true;
    const children = node.children.filter((child) => !child.hidden);
    return (children.find((child) => child.id === node.active) ?? children[0]) === steps[i + 1];
  });
}
