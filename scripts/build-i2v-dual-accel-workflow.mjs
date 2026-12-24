import { access, readFile, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { randomUUID } from "node:crypto";

const [sourcePath, templatePath, outputPath] = process.argv.slice(2);

if (!sourcePath || !templatePath || !outputPath) {
  throw new Error(
    "Usage: node scripts/build-i2v-dual-accel-workflow.mjs <source-i2v.json> <dual-switch-template.json> <output.json>",
  );
}

try {
  await access(outputPath, constants.F_OK);
  throw new Error(`Refusing to overwrite existing workflow: ${outputPath}`);
} catch (error) {
  if (error?.code !== "ENOENT") {
    throw error;
  }
}

const source = JSON.parse(await readFile(sourcePath, "utf8"));
const template = JSON.parse(await readFile(templatePath, "utf8"));
const clone = (value) => structuredClone(value);

const workflow = clone(source);
const subgraph = workflow?.definitions?.subgraphs?.[0];
const templateSubgraph = template?.definitions?.subgraphs?.[0];

if (!subgraph || !templateSubgraph) {
  throw new Error("Source and template must each contain one subgraph definition");
}

const outerNode = workflow.nodes.find((node) => node.type === subgraph.id);
if (!outerNode) {
  throw new Error("Source outer subgraph node was not found");
}

if (
  subgraph.nodes.some((node) =>
    ["MiniMaxH3MemoryEfficientSageAttentionPatch", "SpectrumApplyMiniMaxH3"].includes(node.type),
  )
) {
  throw new Error("Source workflow already contains SageAttention or Spectrum nodes");
}

const turboSwitch = subgraph.nodes.find(
  (node) =>
    node.type === "ComfySwitchNode" &&
    node.outputs?.[0]?.type === "MODEL" &&
    node.outputs?.[0]?.links?.includes(234) &&
    node.outputs?.[0]?.links?.includes(241),
);

if (!turboSwitch) {
  throw new Error("Expected Turbo MODEL switch with scheduler/guider links 234 and 241");
}

const schedulerLink = subgraph.links.find((link) => link.id === 234 && link.type === "MODEL");
const guiderLink = subgraph.links.find((link) => link.id === 241 && link.type === "MODEL");
if (!schedulerLink || !guiderLink) {
  throw new Error("Expected scheduler and guider MODEL links were not found");
}

const templateNodes = templateSubgraph.nodes.filter((node) => node.id >= 141 && node.id <= 146);
const templateLinks = templateSubgraph.links.filter((link) => link.id >= 249 && link.id <= 258);
const templateInputs = templateSubgraph.inputs.slice(15, 17);
const templateOuterNode = template.nodes.find((node) => node.type === templateSubgraph.id);

if (
  templateNodes.length !== 6 ||
  templateLinks.length !== 10 ||
  templateInputs.length !== 2 ||
  !templateOuterNode
) {
  throw new Error("Dual-switch template does not match the validated six-node route");
}

const nodeIdMap = new Map([
  [135, turboSwitch.id],
  [141, 129],
  [142, 130],
  [143, 131],
  [144, 132],
  [145, 133],
  [146, 134],
]);
const linkIdMap = new Map([
  [249, 248],
  [250, 249],
  [251, 250],
  [252, 251],
  [253, 252],
  [254, 253],
  [255, 254],
  [256, 255],
  [257, 256],
  [258, 257],
]);

const mapNodeId = (id) => nodeIdMap.get(id) ?? id;
const mapLinkId = (id) => (id == null ? id : linkIdMap.get(id) ?? id);

for (const node of templateNodes) {
  const next = clone(node);
  next.id = mapNodeId(next.id);
  for (const input of next.inputs ?? []) {
    input.link = mapLinkId(input.link);
  }
  for (const output of next.outputs ?? []) {
    output.links = output.links?.map(mapLinkId) ?? output.links;
  }
  subgraph.nodes.push(next);
}

for (const link of templateLinks) {
  const next = clone(link);
  next.id = mapLinkId(next.id);
  next.origin_id = mapNodeId(next.origin_id);
  next.target_id = mapNodeId(next.target_id);
  subgraph.links.push(next);
}

for (const input of templateInputs) {
  const next = clone(input);
  next.id = randomUUID();
  next.linkIds = next.linkIds.map(mapLinkId);
  subgraph.inputs.push(next);
}

for (const input of templateOuterNode.inputs.slice(15, 17)) {
  outerNode.inputs.push(clone(input));
}
outerNode.widgets_values.push(false, false);

turboSwitch.outputs[0].links = [248, 249];
schedulerLink.origin_id = 133;
guiderLink.origin_id = 133;

workflow.id = randomUUID();
const newSubgraphId = randomUUID();
outerNode.type = newSubgraphId;
outerNode.size = [outerNode.size[0], Math.max(700, outerNode.size[1] + 70)];
subgraph.id = newSubgraphId;
subgraph.name = "Image to Video (MiniMax H3) + Sage/Spectrum";
subgraph.inputNode.bounding[3] += 40;
subgraph.state.lastNodeId = 134;
subgraph.state.lastLinkId = 257;
workflow.last_node_id = 134;
workflow.last_link_id = 257;
workflow.revision = 0;

await writeFile(outputPath, JSON.stringify(workflow), "utf8");

console.log(
  JSON.stringify(
    {
      outputPath,
      workflowId: workflow.id,
      subgraphId: subgraph.id,
      rootNodes: workflow.nodes.length,
      subgraphNodes: subgraph.nodes.length,
      subgraphLinks: subgraph.links.length,
      subgraphInputs: subgraph.inputs.length,
      preservedPromptPrefix: String(outerNode.widgets_values[0]).slice(0, 72),
      preservedWidthHeight: outerNode.inputs.slice(3, 5).map((input) => input.link),
      switches: outerNode.inputs.slice(15, 17).map((input) => input.label),
    },
    null,
    2,
  ),
);
