// Run with Node >= 22.18: node --test src/services/imageRegions.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPS } from 'pdfjs-dist';
import { PDFDocument } from '@cantoo/pdf-lib';
import { imagePaths } from './imageRegions.ts';
import { convertPdfToDarkMode } from './pdfDarkConverter.ts';

const paths = (...ops) => imagePaths({
  fnArray: ops.map(([name]) => OPS[name]),
  argsArray: ops.map(([, args]) => args),
});

test('text pages have no exclusions', () => {
  assert.deepEqual(paths(['beginText'], ['endText']), []);
});

test('form and save/restore preserve rotated image corners and parent space', () => {
  const result = paths(
    ['save'], ['transform', [1, 0, 0, 1, 10, 20]],
    ['paintFormXObjectBegin', [[0, 3, -2, 0, 0, 0]]], ['paintImageXObject'],
    ['paintFormXObjectEnd'], ['restore'], ['paintInlineImageXObject'],
  );
  assert.equal(result.length, 2);
  assert.match(result[0], /^10.00000 20.00000 m 10.00000 23.00000 l 8.00000 23.00000 l/);
  assert.match(result[1], /^0.00000 0.00000 m/);
});

test('repeated images and inline groups deduplicate identical placements', () => {
  const result = paths(
    ['paintImageXObjectRepeat', ['id', 3, 4, [10, 20, 30, 40]]],
    ['paintInlineImageXObjectGroup', [null, [{ transform: [3, 0, 0, 4, 10, 20] }]]],
  );
  assert.equal(result.length, 2);
  assert.match(result[1], /^30.00000 40.00000 m/);
});

test('only dim protected regions when brightness is below 100%', async () => {
  const doc = await PDFDocument.create();
  doc.addPage().drawText('Searchable');
  const input = await doc.save();
  const regions = paths(['transform', [50, 0, 0, 40, 10, 10]], ['paintImageXObject']);
  for (const brightness of [undefined, 1, 0.8]) {
    const { darkPdfBytes } = await convertPdfToDarkMode(input, {
      diffColor: [1, 1, 1],
      images: brightness === undefined ? undefined : { paths: [regions], brightness },
    });
    const result = await PDFDocument.load(darkPdfBytes);
    const states = result.getPage(0).node.normalizedEntries().ExtGState;
    const names = states.keys().map(String);
    assert.ok(names.includes('/GS_Dark'));
    assert.equal(names.includes('/GS_ImageDim'), brightness === 0.8);
  }
});
