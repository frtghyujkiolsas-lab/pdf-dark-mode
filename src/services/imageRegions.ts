import { OPS, Util, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist';

type Operators = Awaited<ReturnType<PDFPageProxy['getOperatorList']>>;
const identity = [1, 0, 0, 1, 0, 0];

// PDF images occupy the unit square in the current user space. Keep the
// transformed corners (not a bounding box) so rotated images leave no gaps.
export function imagePaths({ fnArray, argsArray }: Operators): string[] {
  let matrix = identity;
  const stack: number[][] = [];
  const paths = new Set<string>();

  function add([a, b, c, d, x, y]: number[]) {
    if (![a, b, c, d, x, y].every(Number.isFinite) || a * d === b * c) return;
    const points = [[x, y], [x + a, y + b], [x + a + c, y + b + d], [x + c, y + d]];
    // Consistent winding lets one nonzero fill dim overlapping regions once.
    if (a * d < b * c) points.reverse();
    paths.add(points.map(([u, v], i) =>
      `${u.toFixed(5)} ${v.toFixed(5)} ${i ? 'l' : 'm'}`
    ).join(' ') + ' h');
  }

  fnArray.forEach((op, i) => {
    const args = argsArray[i];
    switch (op) {
      case OPS.save:
      case OPS.paintFormXObjectBegin:
        stack.push(matrix);
        if (op === OPS.paintFormXObjectBegin && args[0]) matrix = Util.transform(matrix, args[0]);
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        matrix = stack.pop() ?? identity;
        break;
      case OPS.transform:
        matrix = Util.transform(matrix, args);
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
        add(matrix);
        break;
      case OPS.paintImageXObjectRepeat: {
        const [, sx, sy, positions] = args;
        for (let j = 0; j < positions.length; j += 2) {
          add(Util.transform(matrix, [sx, 0, 0, sy, positions[j], positions[j + 1]]));
        }
        break;
      }
      case OPS.paintInlineImageXObjectGroup:
        for (const item of args[1]) add(Util.transform(matrix, item.transform));
        break;
    }
  });
  return [...paths];
}

// Only keep geometry, never decoded pixels. Caller supplies a dedicated document.
export async function collectImagePaths(doc: PDFDocumentProxy): Promise<string[][]> {
  const paths: string[][] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      paths.push(imagePaths(await page.getOperatorList({ annotationMode: 0 })));
      page.cleanup();
    }
    return paths;
  } finally {
    await doc.destroy();
  }
}
