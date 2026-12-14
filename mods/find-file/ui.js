const ICONS = {
  cls: "salesforce", trigger: "salesforce", apex: "salesforce", soql: "salesforce", json: "json", xml: "xml", js: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", tsx: "react", jsx: "react", html: "html", css: "css", scss: "css", md: "markdown", py: "python", yml: "yaml", yaml: "yaml",
  sh: "console", zsh: "console", png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "svg",
};

export const fileIcon = (path) => `mods/find-file/icons/${ICONS[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "file"}.svg`;
