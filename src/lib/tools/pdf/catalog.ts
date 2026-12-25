export type PdfToolCategory =
  | "Organize Pages"
  | "Combine & Overlay"
  | "Text & Markup"
  | "Images"
  | "Document";

export const PDF_TOOL_CATEGORIES: PdfToolCategory[] = [
  "Organize Pages",
  "Combine & Overlay",
  "Text & Markup",
  "Images",
  "Document",
];

export type PdfInputKind = "pdf" | "pdfs" | "image" | "any";

export interface PdfToolInputSpec {
  name: string;
  label: string;
  kind: PdfInputKind;
  required?: boolean;
  multiple?: boolean;
  minFiles?: number;
  maxFiles?: number;
  help?: string;
}

export type PdfFieldType =
  | "text"
  | "number"
  | "select"
  | "checkbox"
  | "color"
  | "textarea"
  | "date";

export interface PdfToolField {
  name: string;
  label: string;
  type: PdfFieldType;
  required?: boolean;
  defaultValue?: string | boolean;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  help?: string;
}

export interface PdfToolDefinition {
  key: string;
  name: string;
  category: PdfToolCategory;
  summary: string;
  description: string;
  inputs: PdfToolInputSpec[];
  fields: PdfToolField[];
}

const FONT_OPTIONS = [
  { value: "Helvetica", label: "Helvetica" },
  { value: "Helvetica-Bold", label: "Helvetica Bold" },
  { value: "Helvetica-Oblique", label: "Helvetica Italic" },
  { value: "TimesRoman", label: "Times Roman" },
  { value: "TimesRoman-Bold", label: "Times Roman Bold" },
  { value: "Courier", label: "Courier" },
  { value: "Courier-Bold", label: "Courier Bold" },
];

const PAGE_SELECTION_HELP =
  "1-based page numbers and ranges, e.g. 1-3,5,8-10. Use all for every page.";
const PDF_INPUT: PdfToolInputSpec = {
  name: "source",
  label: "PDF file",
  kind: "pdf",
  required: true,
};

export const PDF_TOOLS: PdfToolDefinition[] = [
  // ── Organize Pages ──────────────────────────────────────────────
  {
    key: "merge-pdfs",
    name: "Merge PDFs",
    category: "Combine & Overlay",
    summary: "Combine multiple PDF files into one document in the selected order.",
    description:
      "Creates one PDF containing every page of the selected files, in the order chosen in the file picker. Up to 10 files, 20 MB each.",
    inputs: [
      {
        name: "files",
        label: "PDF files",
        kind: "pdfs",
        required: true,
        multiple: true,
        minFiles: 2,
        maxFiles: 10,
        help: "Select two or more PDFs. They are combined in the order listed.",
      },
    ],
    fields: [],
  },
  {
    key: "split-pdf",
    name: "Split PDF",
    category: "Organize Pages",
    summary: "Split a PDF into several files by fixed page chunks or page groups.",
    description:
      "Produces multiple PDF outputs. Use every N pages to cut a document into equal chunks, or list comma-separated page groups where each group becomes its own PDF.",
    inputs: [PDF_INPUT],
    fields: [
      {
        name: "mode",
        label: "Split mode",
        type: "select",
        defaultValue: "every-n-pages",
        options: [
          { value: "every-n-pages", label: "Every N pages" },
          { value: "by-ranges", label: "By page groups" },
        ],
      },
      {
        name: "chunkSize",
        label: "Pages per file",
        type: "number",
        defaultValue: "1",
        min: 1,
        max: 500,
        help: "Used when split mode is Every N pages.",
      },
      {
        name: "ranges",
        label: "Page groups",
        type: "text",
        defaultValue: "1-3, 4-6",
        placeholder: "1-3, 4-6, 7",
        help: "Used when split mode is By page groups. Each comma-separated group becomes a separate PDF.",
      },
    ],
  },
  {
    key: "extract-pages",
    name: "Extract pages",
    category: "Organize Pages",
    summary: "Keep only the selected pages in a new PDF.",
    description:
      "Copies the chosen pages into a new document. Pages appear in the order listed.",
    inputs: [PDF_INPUT],
    fields: [
      {
        name: "pages",
        label: "Pages",
        type: "text",
        required: true,
        defaultValue: "1-3",
        placeholder: "1-3,5",
        help: PAGE_SELECTION_HELP,
      },
    ],
  },
  {
    key: "remove-pages",
    name: "Remove pages",
    category: "Organize Pages",
    summary: "Delete selected pages from a PDF.",
    description:
      "Removes the chosen pages and keeps everything else. At least one page must remain.",
    inputs: [PDF_INPUT],
    fields: [
      {
        name: "pages",
        label: "Pages to remove",
        type: "text",
        required: true,
        placeholder: "2,4-6",
        help: PAGE_SELECTION_HELP,
      },
    ],
  },
  {
    key: "reorder-pages",
    name: "Reorder pages",
    category: "Organize Pages",
    summary: "Arrange pages in a new order.",
    description:
      "Lists pages in the new order. Pages omitted from the list are appended in their original order.",
    inputs: [PDF_INPUT],
    fields: [
      {
        name: "order",
        label: "New page order",
        type: "text",
        required: true,
        placeholder: "3,1,2,4",
        help: "1-based page numbers in the desired order. Every page may appear once.",
      },
    ],
  },
  {
    key: "rotate-pages",
    name: "Rotate pages",
    category: "Organize Pages",
    summary: "Rotate selected pages clockwise by 90, 180 or 270 degrees.",
    description:
      "Adds rotation to the selected pages while keeping existing rotation.",
    inputs: [PDF_INPUT],
    fields: [
      { name: "pages", label: "Pages", type: "text", defaultValue: "all", help: PAGE_SELECTION_HELP },
      {
        name: "angle",
        label: "Rotate clockwise",
        type: "select",
        defaultValue: "90",
        options: [
          { value: "90", label: "90 degrees" },
          { value: "180", label: "180 degrees" },
          { value: "270", label: "270 degrees" },
        ],
      },
    ],
  },
  {
    key: "crop-pages",
    name: "Crop pages",
    category: "Organize Pages",
    summary: "Trim margins from selected pages.",
    description:
      "Sets the visible crop box using margins in PDF points (72 points = 1 inch).",
    inputs: [PDF_INPUT],
    fields: [
      { name: "pages", label: "Pages", type: "text", defaultValue: "all", help: PAGE_SELECTION_HELP },
      { name: "top", label: "Top margin (pt)", type: "number", defaultValue: "0", min: 0 },
      { name: "right", label: "Right margin (pt)", type: "number", defaultValue: "0", min: 0 },
      { name: "bottom", label: "Bottom margin (pt)", type: "number", defaultValue: "0", min: 0 },
      { name: "left", label: "Left margin (pt)", type: "number", defaultValue: "0", min: 0 },
    ],
  },
  {
    key: "insert-pages",
    name: "Insert pages from PDF",
    category: "Combine & Overlay",
    summary: "Insert pages from another PDF into a document.",
    description:
      "Copies pages from a second PDF into the base document at a chosen position.",
    inputs: [
      { ...PDF_INPUT, name: "base", label: "Base PDF" },
      { ...PDF_INPUT, name: "source", label: "PDF to insert" },
    ],
    fields: [
      {
        name: "sourcePages",
        label: "Pages to insert",
        type: "text",
        defaultValue: "all",
        help: PAGE_SELECTION_HELP,
      },
      {
        name: "position",
        label: "Insert before page",
        type: "number",
        defaultValue: "0",
        min: 0,
        help: "0 appends the pages at the end. Otherwise insert before this 1-based page number.",
      },
    ],
  },
  {
    key: "add-blank-pages",
    name: "Add blank pages",
    category: "Combine & Overlay",
    summary: "Insert blank pages at a position with a chosen size.",
    description:
      "Adds one or more empty pages. Choose Match first page, A4, Letter, Legal or custom points.",
    inputs: [PDF_INPUT],
    fields: [
      { name: "count", label: "Number of pages", type: "number", defaultValue: "1", min: 1, max: 100 },
      {
        name: "position",
        label: "Insert before page",
        type: "number",
        defaultValue: "0",
        min: 0,
        help: "0 appends at the end. Otherwise insert before this 1-based page number.",
      },
      {
        name: "size",
        label: "Page size",
        type: "select",
        defaultValue: "a4",
        options: [
          { value: "match", label: "Match first page" },
          { value: "a4", label: "A4 (595 x 842 pt)" },
          { value: "letter", label: "Letter (612 x 792 pt)" },
          { value: "legal", label: "Legal (612 x 1008 pt)" },
          { value: "custom", label: "Custom size" },
        ],
      },
      { name: "width", label: "Custom width (pt)", type: "number", defaultValue: "595", min: 36, max: 5000 },
      { name: "height", label: "Custom height (pt)", type: "number", defaultValue: "842", min: 36, max: 5000 },
    ],
  },
  {
    key: "duplicate-pages",
    name: "Duplicate pages",
    category: "Combine & Overlay",
    summary: "Append copies of selected pages.",
    description:
      "Copies the selected pages and appends them to the end of the document.",
    inputs: [PDF_INPUT],
    fields: [
      { name: "pages", label: "Pages", type: "text", defaultValue: "all", help: PAGE_SELECTION_HELP },
      { name: "copies", label: "Copies", type: "number", defaultValue: "1", min: 1, max: 50 },
    ],
  },
  {
    key: "overlay-pdf",
    name: "Overlay PDF",
    category: "Combine & Overlay",
    summary: "Stamp a page from one PDF onto pages of another.",
    description:
      "Draws one page of the overlay PDF on top of selected base pages. Fit scale keeps the overlay aspect ratio.",
    inputs: [
      { ...PDF_INPUT, name: "base", label: "Base PDF" },
      { ...PDF_INPUT, name: "overlay", label: "Overlay PDF" },
    ],
    fields: [
      { name: "pages", label: "Base pages", type: "text", defaultValue: "all", help: PAGE_SELECTION_HELP },
      { name: "overlayPage", label: "Overlay page number", type: "number", defaultValue: "1", min: 1 },
      {
        name: "fit",
        label: "Scale mode",
        type: "select",
        defaultValue: "fit",
        options: [
          { value: "fit", label: "Fit inside page (keep aspect)" },
          { value: "stretch", label: "Stretch to page" },
          { value: "original", label: "Original size (centered)" },
        ],
      },
      { name: "opacity", label: "Opacity (0.05-1)", type: "number", defaultValue: "1", min: 0.05, max: 1, step: 0.05 },
    ],
  },

  // ── Text & Markup ───────────────────────────────────────────────
  {
    key: "add-text",
    name: "Add text",
    category: "Text & Markup",
    summary: "Draw text on selected pages.",
    description:
      "Adds wrapped or single-line text using standard PDF fonts. Coordinates are in PDF points from the bottom-left; presets use the margin.",
    inputs: [PDF_INPUT],
    fields: [
      { name: "text", label: "Text", type: "textarea", required: true, placeholder: "Enter text to add" },
      { name: "pages", label: "Pages", type: "text", defaultValue: "all", help: PAGE_SELECTION_HELP },
      { name: "font", label: "Font", type: "select", defaultValue: "Helvetica", options: FONT_OPTIONS },
      { name: "fontSize", label: "Font size", type: "number", defaultValue: "14", min: 4, max: 200 },
      { name: "color", label: "Color", type: "color", defaultValue: "#000000" },
      { name: "opacity", label: "Opacity (0.05-1)", type: "number", defaultValue: "1", min: 0.05, max: 1, step: 0.05 },
      {
        name: "position",
        label: "Position",
        type: "select",
        defaultValue: "top-left",
        options: [
          { value: "top-left", label: "Top left" },
          { value: "top-center", label: "Top center" },
          { value: "top-right", label: "Top right" },
          { value: "center", label: "Center" },
          { value: "bottom-left", label: "Bottom left" },
          { value: "bottom-center", label: "Bottom center" },
          { value: "bottom-right", label: "Bottom right" },
          { value: "custom", label: "Custom x / y" },
        ],
      },
      { name: "margin", label: "Margin (pt)", type: "number", defaultValue: "36", min: 0 },
      { name: "x", label: "Custom x (pt from left)", type: "number", defaultValue: "36", min: 0, help: "Used when position is Custom x / y." },
      { name: "y", label: "Custom y (pt from bottom)", type: "number", defaultValue: "750", min: 0, help: "Used when position is Custom x / y." },
      { name: "width", label: "Wrap width (pt, 0 = no wrap)", type: "number", defaultValue: "0", min: 0 },
      { name: "align", label: "Alignment", type: "select", defaultValue: "left", options: [
        { value: "left", label: "Left" },
        { value: "center", label: "Center" },
        { value: "right", label: "Right" },
      ] },
      { name: "lineHeight", label: "Line height multiplier", type: "number", defaultValue: "1.3", min: 0.8, max: 4, step: 0.1 },
      { name: "rotation", label: "Rotation (degrees)", type: "number", defaultValue: "0", min: -180, max: 180 },
    ],
  },
  {
    key: "add-watermark",
    name: "Add watermark",
    category: "Text & Markup",
    summary: "Stamp diagonal or tiled text watermarks.",
    description:
      "Adds semi-transparent text across selected pages, either tiled or centered.",
    inputs: [PDF_INPUT],
    fields: [
      { name: "text", label: "Watermark text", type: "text", required: true, defaultValue: "CONFIDENTIAL" },
      { name: "pages", label: "Pages", type: "text", defaultValue: "all", help: PAGE_SELECTION_HELP },
      { name: "font", label: "Font", type: "select", defaultValue: "Helvetica-Bold", options: FONT_OPTIONS },
      { name: "fontSize", label: "Font size", type: "number", defaultValue: "48", min: 6, max: 300 },
      { name: "color", label: "Color", type: "color", defaultValue: "#9CA3AF" },
      { name: "opacity", label: "Opacity (0.05-1)", type: "number", defaultValue: "0.15", min: 0.05, max: 1, step: 0.05 },
      { name: "rotation", label: "Rotation (degrees)", type: "number", defaultValue: "-45", min: -180, max: 180 },
      { name: "tile", label: "Repeat across page", type: "checkbox", defaultValue: true },
      { name: "spacingX", label: "Horizontal spacing (pt)", type: "number", defaultValue: "220", min: 40, max: 2000 },
      { name: "spacingY", label: "Vertical spacing (pt)", type: "number", defaultValue: "160", min: 40, max: 2000 },
    ],
  },
  {
    key: "add-page-numbers",
    name: "Add page numbers",
    category: "Text & Markup",
    summary: "Stamp page numbers in a header or footer.",
    description:
      "Adds numbers to selected pages. Custom format supports {page} and {total} placeholders.",
    inputs: [PDF_INPUT],
    fields: [
      { name: "pages", label: "Pages", type: "text", defaultValue: "all", help: PAGE_SELECTION_HELP },
      {
        name: "format",
        label: "Format",
        type: "select",
        defaultValue: "page-n-of-total",
        options: [
          { value: "n", label: "1" },
          { value: "page-n", label: "Page 1" },
          { value: "page-n-of-total", label: "Page 1 of 10" },
          { value: "n-of-total", label: "1 of 10" },
          { value: "custom", label: "Custom" },
        ],
      },
      { name: "customFormat", label: "Custom format", type: "text", defaultValue: "Page {page} of {total}", help: "Use {page} and {total}." },
      {
        name: "position",
        label: "Position",
        type: "select",
        defaultValue: "bottom-center",
        options: [
          { value: "bottom-center", label: "Bottom center" },
          { value: "bottom-left", label: "Bottom left" },
          { value: "bottom-right", label: "Bottom right" },
          { value: "top-center", label: "Top center" },
          { value: "top-left", label: "Top left" },
          { value: "top-right", label: "Top right" },
        ],
      },
      { name: "margin", label: "Margin (pt)", type: "number", defaultValue: "24", min: 0 },
      { name: "font", label: "Font", type: "select", defaultValue: "Helvetica", options: FONT_OPTIONS },
      { name: "fontSize", label: "Font size", type: "number", defaultValue: "10", min: 4, max: 100 },
      { name: "color", label: "Color", type: "color", defaultValue: "#000000" },
      { name: "startNumber", label: "Start number", type: "number", defaultValue: "1", min: 0 },
    ],
  },
  {
    key: "draw-shape",
    name: "Draw shape or cover area",
    category: "Text & Markup",
    summary: "Draw rectangles, ellipses or lines, including white cover boxes.",
    description:
      "Draws a vector shape on selected pages. A filled white rectangle can visually cover an area; this is not cryptographic redaction.",
    inputs: [PDF_INPUT],
    fields: [
      {
        name: "shape",
        label: "Shape",
        type: "select",
        defaultValue: "rectangle",
        options: [
          { value: "rectangle", label: "Rectangle" },
          { value: "ellipse", label: "Ellipse" },
          { value: "line", label: "Line (x,y to x+width,y+height)" },
        ],
      },
      { name: "pages", label: "Pages", type: "text", defaultValue: "all", help: PAGE_SELECTION_HELP },
      { name: "x", label: "X (pt from left)", type: "number", defaultValue: "36", min: 0 },
      { name: "y", label: "Y (pt from bottom)", type: "number", defaultValue: "36", min: 0 },
      { name: "width", label: "Width / delta X (pt)", type: "number", defaultValue: "200", min: 0 },
      { name: "height", label: "Height / delta Y (pt)", type: "number", defaultValue: "100", min: 0 },
      { name: "fill", label: "Fill shape", type: "checkbox", defaultValue: true },
      { name: "fillColor", label: "Fill color", type: "color", defaultValue: "#FFFFFF" },
      { name: "borderColor", label: "Border color", type: "color", defaultValue: "#000000" },
      { name: "borderWidth", label: "Border width", type: "number", defaultValue: "1", min: 0, max: 100, step: 0.5 },
      { name: "opacity", label: "Opacity (0.05-1)", type: "number", defaultValue: "1", min: 0.05, max: 1, step: 0.05 },
    ],
  },

  // ── Images ──────────────────────────────────────────────────────
  {
    key: "add-image",
    name: "Add image",
    category: "Images",
    summary: "Place a PNG or JPEG image on selected pages.",
    description:
      "Embeds an image at a preset or custom position. Leave width and height at 0 to use the image's native size.",
    inputs: [
      PDF_INPUT,
      { name: "image", label: "Image (PNG or JPEG)", kind: "image", required: true },
    ],
    fields: [
      { name: "pages", label: "Pages", type: "text", defaultValue: "all", help: PAGE_SELECTION_HELP },
      { name: "position", label: "Position", type: "select", defaultValue: "center", options: [
        { value: "center", label: "Center" },
        { value: "top-left", label: "Top left" },
        { value: "top-center", label: "Top center" },
        { value: "top-right", label: "Top right" },
        { value: "bottom-left", label: "Bottom left" },
        { value: "bottom-center", label: "Bottom center" },
        { value: "bottom-right", label: "Bottom right" },
        { value: "custom", label: "Custom x / y" },
      ] },
      { name: "margin", label: "Margin (pt)", type: "number", defaultValue: "36", min: 0 },
      { name: "x", label: "Custom x (pt from left)", type: "number", defaultValue: "36", min: 0 },
      { name: "y", label: "Custom y (pt from bottom)", type: "number", defaultValue: "36", min: 0 },
      { name: "width", label: "Width (pt, 0 = native)", type: "number", defaultValue: "0", min: 0 },
      { name: "height", label: "Height (pt, 0 = native)", type: "number", defaultValue: "0", min: 0 },
      { name: "keepAspect", label: "Keep aspect ratio", type: "checkbox", defaultValue: true },
      { name: "opacity", label: "Opacity (0.05-1)", type: "number", defaultValue: "1", min: 0.05, max: 1, step: 0.05 },
      { name: "rotation", label: "Rotation (degrees)", type: "number", defaultValue: "0", min: -180, max: 180 },
    ],
  },
  {
    key: "remove-images",
    name: "Remove images",
    category: "Images",
    summary: "Remove raster image drawings from selected pages.",
    description:
      "Removes image XObjects and their draw calls from the selected pages. Text and vector shapes remain. Images used inside embedded form XObjects are not removed.",
    inputs: [PDF_INPUT],
    fields: [
      { name: "pages", label: "Pages", type: "text", defaultValue: "all", help: PAGE_SELECTION_HELP },
    ],
  },

  // ── Document ────────────────────────────────────────────────────
  {
    key: "edit-metadata",
    name: "Edit metadata",
    category: "Document",
    summary: "Change title, author, subject, keywords and dates.",
    description:
      "Sets document information fields. Blank fields are left unchanged unless Clear blank fields is enabled.",
    inputs: [PDF_INPUT],
    fields: [
      { name: "title", label: "Title", type: "text" },
      { name: "author", label: "Author", type: "text" },
      { name: "subject", label: "Subject", type: "text" },
      { name: "keywords", label: "Keywords", type: "text", placeholder: "invoice, 2026" },
      { name: "creator", label: "Creator", type: "text" },
      { name: "producer", label: "Producer", type: "text" },
      { name: "creationDate", label: "Creation date", type: "date", help: "Date only (YYYY-MM-DD)." },
      { name: "modificationDate", label: "Modification date", type: "date", help: "Date only (YYYY-MM-DD)." },
      { name: "clearUnset", label: "Clear fields left blank", type: "checkbox", defaultValue: false },
    ],
  },
  {
    key: "attach-file",
    name: "Attach file",
    category: "Document",
    summary: "Embed a file inside the PDF as an attachment.",
    description:
      "Adds an embedded file attachment that PDF readers show in their attachments panel.",
    inputs: [
      PDF_INPUT,
      { name: "attachment", label: "File to attach", kind: "any", required: true },
    ],
    fields: [
      { name: "description", label: "Description", type: "text" },
      { name: "attachmentName", label: "Attachment name (optional)", type: "text", help: "Defaults to the uploaded file name." },
    ],
  },
];

export const PDF_TOOL_BY_KEY = new Map(PDF_TOOLS.map((tool) => [tool.key, tool]));

export function toolsByCategory(): { category: PdfToolCategory; tools: PdfToolDefinition[] }[] {
  return PDF_TOOL_CATEGORIES.map((category) => ({
    category,
    tools: PDF_TOOLS.filter((tool) => tool.category === category),
  }));
}

export const MAX_PDF_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_PDF_TOTAL_BYTES = 40 * 1024 * 1024;
export const MAX_PDF_CONCURRENT_RUNS = 2;
