export type NewFileTemplate = "docx" | "xlsx" | "pptx";

export interface NewFileType {
  extension: string;
  label: string;
  /** File name suggested in the dialog. */
  suggested: string;
  content: string;
  template?: NewFileTemplate;
}

/**
 * What 新建 offers, in the order people actually reach for it: the documents
 * you make every day first, code formats after. Office entries are real OOXML
 * packages built by the service (an empty file would not open in Word).
 */
export const NEW_FILE_TYPES: NewFileType[] = [
  { extension: "txt", label: "文本文档", suggested: "新建文本文档", content: "" },
  { extension: "md", label: "Markdown", suggested: "新建 Markdown", content: "# 标题\n\n" },
  {
    extension: "docx",
    label: "Word 文档",
    suggested: "新建 Word 文档",
    content: "",
    template: "docx",
  },
  {
    extension: "xlsx",
    label: "Excel 表格",
    suggested: "新建 Excel 表格",
    content: "",
    template: "xlsx",
  },
  {
    extension: "pptx",
    label: "PowerPoint 演示文稿",
    suggested: "新建演示文稿",
    content: "",
    template: "pptx",
  },
  { extension: "csv", label: "CSV 表格", suggested: "新建表格", content: "" },
  { extension: "json", label: "JSON", suggested: "新建 JSON", content: "{\n  \n}\n" },
  { extension: "ts", label: "TypeScript", suggested: "新建 TypeScript", content: "export {};\n" },
  { extension: "js", label: "JavaScript", suggested: "新建 JavaScript", content: "" },
  {
    extension: "html",
    label: "HTML",
    suggested: "新建 HTML",
    content:
      '<!doctype html>\n<html lang="zh-CN">\n  <head>\n    <meta charset="utf-8" />\n    <title>Document</title>\n  </head>\n  <body></body>\n</html>\n',
  },
  { extension: "py", label: "Python", suggested: "新建 Python", content: "" },
];