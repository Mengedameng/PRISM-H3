import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const [sourcePath, outputPath] = process.argv.slice(2);
if (!sourcePath || !outputPath) {
  throw new Error(
    "Usage: node scripts/validate-r2v-dual-accel-workflow.mjs <source-r2v.json> <output.json>",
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

function validateGraph(nodes, links) {
  const nodeIds = nodes.map((node) => node.id);
  const linkIds = links.map((link) => link[0]);
  fail(new Set(nodeIds).size === nodeIds.length, "duplicate node id");
  fail(new Set(linkIds).size === linkIds.length, "duplicate link id");

  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const linkMap = new Map(links.map((link) => [link[0], link]));

  for (const link of links) {
    const [id, originId, originSlot, targetId, targetSlot] = link;
    const origin = nodeMap.get(originId);
    const target = nodeMap.get(targetId);
    fail(Boolean(origin), `link ${id} missing origin node ${originId}`);
    fail(Boolean(target), `link ${id} missing target node ${targetId}`);
    fail(origin?.outputs?.[originSlot]?.links?.includes(id), `link ${id} absent from origin output`);
    fail(target?.inputs?.[targetSlot]?.link === id, `link ${id} absent from target input`);
  }

  for (const node of nodes) {
    for (const input of node.inputs ?? []) {
      if (input.link != null) fail(linkMap.has(input.link), `node ${node.id} references missing input link`);
    }
    for (const outputSlot of node.outputs ?? []) {
      for (const linkId of outputSlot.links ?? []) {
        fail(linkMap.has(linkId), `node ${node.id} references missing output link ${linkId}`);
      }
    }
  }
}

validateGraph(output.nodes, output.links);

const sourceById = new Map(source.nodes.map((node) => [node.id, node]));
const outputById = new Map(output.nodes.map((node) => [node.id, node]));
for (const [id, sourceNode] of sourceById) {
  const outputNode = outputById.get(id);
  fail(Boolean(outputNode), `source node ${id} is missing`);
  if (![127, 141].includes(id)) {
    fail(equal(sourceNode, outputNode), `source node ${id} changed unexpectedly`);
  }
}

const sourceLinks = new Map(source.links.map((link) => [link[0], link]));
const outputLinks = new Map(output.links.map((link) => [link[0], link]));
for (const [id, sourceLink] of sourceLinks) {
  const outputLink = outputLinks.get(id);
  fail(Boolean(outputLink), `source link ${id} is missing`);
  if (![252, 288].includes(id)) {
    fail(equal(sourceLink, outputLink), `source link ${id} changed unexpectedly`);
  }
}

const expectedAddedTypes = new Map([
  [147, "MiniMaxH3MemoryEfficientSageAttentionPatch"],
  [148, "ComfySwitchNode"],
  [149, "PrimitiveBoolean"],
  [150, "SpectrumApplyMiniMaxH3"],
  [151, "ComfySwitchNode"],
  [152, "PrimitiveBoolean"],
]);
for (const [id, type] of expectedAddedTypes) {
  fail(outputById.get(id)?.type === type, `added node ${id} must be ${type}`);
}

const sageBoolean = outputById.get(149);
const spectrumBoolean = outputById.get(152);
fail(sageBoolean?.title === "Boolean (启用 SageAttention)", "Sage switch title is incorrect");
fail(spectrumBoolean?.title === "Boolean (启用 Spectrum)", "Spectrum switch title is incorrect");
fail(sageBoolean?.widgets_values?.[0] === false, "Sage switch must default to false");
fail(spectrumBoolean?.widgets_values?.[0] === false, "Spectrum switch must default to false");

const expectedRoutes = new Map([
  [252, [151, 124, "MODEL"]],
  [288, [151, 126, "MODEL"]],
  [292, [141, 147, "MODEL"]],
  [293, [141, 148, "MODEL"]],
  [294, [147, 148, "MODEL"]],
  [295, [149, 148, "BOOLEAN"]],
  [296, [148, 150, "MODEL"]],
  [297, [148, 151, "MODEL"]],
  [298, [150, 151, "MODEL"]],
  [299, [152, 151, "BOOLEAN"]],
]);
for (const [id, [originId, targetId, type]] of expectedRoutes) {
  const link = outputLinks.get(id);
  fail(
    link?.[1] === originId && link?.[3] === targetId && link?.[5] === type,
    `link ${id} route mismatch`,
  );
}

const unet = outputById.get(127);
const turboSwitch = outputById.get(141);
fail(equal(unet?.outputs?.[0]?.links, [285, 287]), "UNET output must only feed the Turbo branch");
fail(equal(turboSwitch?.outputs?.[0]?.links, [292, 293]), "Turbo switch must feed the Sage route");

fail(equal(source.groups, output.groups.slice(0, source.groups.length)), "existing groups changed");
fail(output.groups.at(-1)?.title === "Sage / Spectrum 双开关（新手只改这里）", "switch group missing");

for (const nodeId of [127, 136, 137, 138, 139, 145]) {
  fail(
    equal(sourceById.get(nodeId)?.widgets_values, outputById.get(nodeId)?.widgets_values),
    `node ${nodeId} widget values changed`,
  );
}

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
      nodes: output.nodes.length,
      links: output.links.length,
      model: outputById.get(127).widgets_values[0],
      turboLora: outputById.get(145).widgets_values[0],
      addedSwitches: [
        { title: sageBoolean.title, default: sageBoolean.widgets_values[0] },
        { title: spectrumBoolean.title, default: spectrumBoolean.widgets_values[0] },
      ],
    },
    null,
    2,
  ),
);
