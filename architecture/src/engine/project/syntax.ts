import type { Checker } from "typescript/sync";
import * as ts from "typescript/ast";

import type { Location } from "../model/contract.ts";
import type { Signature, SyntaxFacts, SyntaxRequest } from "../rules/contract.ts";
import { createGlobalReader } from "./globals.ts";
import { readSignature } from "./signatures.ts";

export function readDirectives(source: ts.SourceFile, file: string) {
  const comments: Location[] = [];
  const { text } = source;
  const starts = new Set<number>();

  // A text match is only a candidate. Check the actual comment range against the parser's token.
  for (const match of text.matchAll(/\/[/*]\s*(?:oxlint|eslint)-disable\b/g)) {
    // Consecutive comments can all precede the same token. Read that block just once.
    if (!starts.has(match.index)) {
      const token = ts.getTokenAtPosition(source, match.index);

      if (ts.isJsxText(token)) {
        continue;
      }

      const { pos } = token;
      starts.clear();

      for (const range of ts.getLeadingCommentRanges(text, pos) ?? []) {
        starts.add(range.pos);
      }

      for (const range of ts.getTrailingCommentRanges(text, pos) ?? []) {
        starts.add(range.pos);
      }
    }

    if (starts.has(match.index)) {
      const { line, character } = source.getLineAndCharacterOfPosition(match.index);
      comments.push({ file, line: line + 1, column: character + 1 });
    }
  }

  return comments;
}

function readFields({
  node,
  markers,
  locate,
}: {
  readonly node: ts.ObjectLiteralExpression;
  readonly markers: readonly string[];
  readonly locate: (node: ts.Node) => Location;
}) {
  function isMarker(property: ts.ObjectLiteralElementLike) {
    return (
      ts.isPropertyAssignment(property) &&
      ts.isComputedPropertyName(property.name) &&
      ts.isIdentifier(property.name.expression) &&
      markers.includes(property.name.expression.text)
    );
  }

  if (!node.properties.some(isMarker)) {
    return [];
  }

  return node.properties
    .filter((property) => !isMarker(property))
    .map((property) => {
      const name =
        (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) &&
        ts.isIdentifier(property.name)
          ? property.name.text
          : null;

      return { ...locate(property), name };
    });
}

/** Add optional fact collection to the existing import traversal. */
export function createSyntaxReader({
  file,
  request,
  source,
  checker,
  locate,
}: {
  readonly file: string;
  readonly request: SyntaxRequest;
  readonly source: ts.SourceFile;
  readonly checker: Checker;
  readonly locate: (node: ts.Node) => Location;
}) {
  const signatures: Signature[] = [];
  const fields: (Location & { name: string | null })[] = [];
  const { markers, maxParameters } = request;
  const globals = request.globalKey
    ? createGlobalReader({ couldMatch: request.globalKey, checker, locate })
    : undefined;

  function visit(node: ts.Node) {
    if (
      maxParameters !== undefined &&
      ts.isSignatureDeclaration(node) &&
      node.parameters.length > maxParameters
    ) {
      signatures.push(readSignature({ node, checker, locate }));
    }

    if (markers.length && ts.isObjectLiteralExpression(node)) {
      fields.push(...readFields({ node, markers, locate }));
    }

    globals?.visit(node);
  }

  function finish(): SyntaxFacts {
    return {
      fields,
      signatures,
      globals: globals?.finish() ?? [],
      comments: request.comments ? readDirectives(source, file) : [],
    };
  }

  return { visit, finish };
}
