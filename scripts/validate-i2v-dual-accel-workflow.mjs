import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const [sourcePath, outputPath] = process.argv.slice(2);
if (!sourcePath || !outputPath) {
  throw new Error(
    "Usage: node scripts/validate-i2v-dual-accel-workflow.mjs <source-i2v.json> <output.json>",
  );
}

const sourceText = await readFile(sourcePath, "utf8");
const outputText = await readFile(outputPath, "utf8");
const source = JSON.parse(sourceText);
const output = JSON.parse(outputText);
const errors = [];

const fail = (condition, message) => {
  if (!condition) errors.push(message);
};
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sha256 = (text) => createHash("sha256").update(text).digest("hex").toUpperCase();

function validateGraph(nodes, links, { allowVirtual = false, label }) {
  const normalizedLinks = links.map((link) =>
    Array.isArray(link)
      ? {
          id: link[0],
          origin_id: link[1],
          origin_slot: link[2],
          target_id: link[3],
          target_slot: link[4],
          type: link[5],
        }
      : link,
  );
  const nodeIds = nodes.map((node) => node.id);
  fail(new Set(nodeIds).size === nodeIds.length, `${label}: duplicate node id`);

  const linkIds = normalizedLinks.map((link) => link.id);
  fail(new Set(linkIds).size === linkIds.length, `${label}: duplicate link id`);

  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const linkMap = new Map(normalizedLinks.map((link) => [link.id, link]));

  for (const link of normalizedLinks) {
    const origin = nodeMap.get(link.origin_id);
    const target = nodeMap.get(link.target_id);
    fail(origin || (allowVirtual && link.origin_id === -10), `${label}: link ${link.id} missing origin`);
    fail(target || (allowVirtual && link.target_id === -20), `${label}: link ${link.id} missing target`);

    if (origin) {
      const outputSlot = origin.outputs?.[link.origin_slot];
      fail(Boolean(outputSlot), `${label}: link ${link.id} missing origin slot`);
      fail(outputSlot?.links?.includes(link.id), `${label}: link ${link.id} absent from origin output`);
    }
    if (target) {
      const inputSlot = target.inputs?.[link.target_slot];
      fail(Boolean(inputSlot), `${label}: link ${link.id} missing target slot`);
      fail(inputSlot?.link === link.id, `${label}: link ${link.id} absent from target input`);
    }
  }

  for (const node of nodes) {
    for (const input of node.inputs ?? []) {
      if (input.link == null) continue;
      fail(linkMap.has(input.link), `${label}: node ${node.id} input references missing link ${input.link}`);
    }
    for (const outputSlot of node.outputs ?? []) {
      for (const linkId of outputSlot.links ?? []) {
        fail(linkMap.has(linkId), `${label}: node ${node.id} output references missing link ${linkId}`);
      }
    }
  }
}

const sourceSubgraph = source.definitions?.subgraphs?.[0];
const outputSubgraph = output.definitions?.subgraphs?.[0];
const sourceOuter = source.nodes.find((node) => node.type === sourceSubgraph?.id);
const outputOuter = output.nodes.find((node) => node.type === outputSubgraph?.id);

fail(Boolean(sourceSubgraph && outputSubgraph && sourceOuter && outputOuter), "missing source/output subgraph");

validateGraph(output.nodes, output.links, { label: "root" });
validateGraph(outputSubgraph.nodes, outputSubgraph.links, {
  allowVirtual: true,
  label: "subgraph",
});

const allNodeIds = [...output.nodes, ...outputSubgraph.nodes].map((node) => node.id);
const allLinkIds = [
  ...output.links.map((link) => (Array.isArray(link) ? link[0] : link.id)),
  ...outputSubgraph.links.map((link) => link.id),
];
fail(new Set(allNodeIds).size === allNodeIds.length, "workflow-wide duplicate node id");
fail(new Set(allLinkIds).size === allLinkIds.length, "workflow-wide duplicate link id");

const sourceOtherNodes = source.nodes.filter((node) => node.id !== sourceOuter.id);
const outputOtherNodes = output.nodes.filter((node) => node.id !== outputOuter.id);
fail(equal(sourceOtherNodes, outputOtherNodes), "root nodes outside the subgraph changed");
fail(equal(source.links, output.links), "root links changed");
fail(equal(source.groups, output.groups), "root groups changed");
fail(equal(sourceOuter.inputs, outputOuter.inputs.slice(0, 15)), "existing outer inputs changed");
fail(
  equal(sourceOuter.widgets_values, outputOuter.widgets_values.slice(0, sourceOuter.widgets_values.length)),
  "existing outer widget values changed",
);

fail(
  equal(
    outputOuter.inputs.slice(15).map((input) => input.label),
    ["启用 SageAttention", "启用 Spectrum"],
  ),
  "outer switch labels are incorrect",
);
fail(
  equal(outputOuter.widgets_values.slice(sourceOuter.widgets_values.length), [false, false]),
  "outer switches must default to false",
);

const expectedAddedTypes = [
  "MiniMaxH3MemoryEfficientSageAttentionPatch",
  "ComfySwitchNode",
  "PrimitiveBoolean",
  "SpectrumApplyMiniMaxH3",
  "ComfySwitchNode",
  "PrimitiveBoolean",
];
fail(
  equal(
    outputSubgraph.nodes.filter((node) => node.id >= 129).map((node) => node.type),
    expectedAddedTypes,
  ),
  "added acceleration node types are incorrect",
);

const modelLinks = new Map(
  outputSubgraph.links.filter((link) => link.type === "MODEL").map((link) => [link.id, link]),
);
const expectedModelRoute = new Map([
  [234, [133, 9]],
  [241, [133, 16]],
  [248, [122, 129]],
  [249, [122, 130]],
  [250, [129, 130]],
  [253, [130, 132]],
  [254, [130, 133]],
  [255, [132, 133]],
]);
for (const [linkId, [originId, targetId]] of expectedModelRoute) {
  const link = modelLinks.get(linkId);
  fail(link?.origin_id === originId && link?.target_id === targetId, `MODEL link ${linkId} route mismatch`);
}

const widthNode = output.nodes.find((node) => node.id === 127 && node.type === "PrimitiveInt");
const heightNode = output.nodes.find((node) => node.id === 128 && node.type === "PrimitiveInt");
fail(widthNode?.widgets_values?.[0] === 480, "effective width is not preserved at 480");
fail(heightNode?.widgets_values?.[0] === 864, "effective height is not preserved at 864");

if (errors.length) {
  console.error(errors.map((error) => `- ${error}`).join("\n"));
  process.exit(1);
}

console.log(
  JSON.stringify(
    {
      valid: true,
      sourceSha256: sha256(sourceText),
      outputSha256: sha256(outputText),
      outputBytes: Buffer.byteLength(outputText),
      promptPreserved: sourceOuter.widgets_values[0] === outputOuter.widgets_values[0],
      effectiveSize: [widthNode.widgets_values[0], heightNode.widgets_values[0]],
      duration: outputOuter.widgets_values[3],
      turbo: {
        enabled: outputOuter.widgets_values[9],
        lora: outputOuter.widgets_values[10],
        steps: outputOuter.widgets_values[12],
      },
      addedSwitches: outputOuter.inputs.slice(15).map((input, index) => ({
        label: input.label,
        default: outputOuter.widgets_values[sourceOuter.widgets_values.length + index],
      })),
      rootNodes: output.nodes.length,
      rootLinks: output.links.length,
      subgraphNodes: outputSubgraph.nodes.length,
      subgraphLinks: outputSubgraph.links.length,
    },
    null,
    2,
  ),
);
