import { access, readFile, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { randomUUID } from "node:crypto";

const [sourcePath, templatePath, outputPath] = process.argv.slice(2);

if (!sourcePath || !templatePath || !outputPath) {
  throw new Error(
    "Usage: node scripts/build-r2v-dual-accel-workflow.mjs <source-r2v.json> <dual-switch-template.json> <output.json>",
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
const templateSubgraph = template?.definitions?.subgraphs?.[0];

if (!Array.isArray(workflow.nodes) || !Array.isArray(workflow.links) || !templateSubgraph) {
  throw new Error("Source R2V graph or dual-switch template is invalid");
}

if (
  workflow.nodes.some((node) =>
    ["MiniMaxH3MemoryEfficientSageAttentionPatch", "SpectrumApplyMiniMaxH3"].includes(node.type),
  )
) {
  throw new Error("Source workflow already contains SageAttention or Spectrum nodes");
}

const unet = workflow.nodes.find((node) => node.id === 127 && node.type === "UNETLoader");
const scheduler = workflow.nodes.find((node) => node.id === 124 && node.type === "BasicScheduler");
const guider = workflow.nodes.find((node) => node.id === 126 && node.type === "BasicGuider");
const turboSwitch = workflow.nodes.find(
  (node) => node.id === 141 && node.type === "ComfySwitchNode" && node.outputs?.[0]?.type === "MODEL",
);

if (!unet || !scheduler || !guider || !turboSwitch) {
  throw new Error("Expected R2V UNET, scheduler, guider, and Turbo MODEL switch were not found");
}

const schedulerLink = workflow.links.find((link) => link[0] === 252 && link[5] === "MODEL");
const guiderLink = workflow.links.find((link) => link[0] === 288 && link[5] === "MODEL");
if (
  !schedulerLink ||
  schedulerLink[1] !== 127 ||
  schedulerLink[3] !== 124 ||
  !guiderLink ||
  guiderLink[1] !== 141 ||
  guiderLink[3] !== 126
) {
  throw new Error("Expected original R2V scheduler and guider MODEL routes were not found");
}

const sourceNodeIds = [129, 130, 131, 132, 133, 134];
const templateNodes = sourceNodeIds.map((id) => templateSubgraph.nodes.find((node) => node.id === id));
if (templateNodes.some((node) => !node)) {
  throw new Error("Dual-switch template does not contain the validated six-node acceleration route");
}

const nodeIdMap = new Map([
  [129, 147],
  [130, 148],
  [131, 149],
  [132, 150],
  [133, 151],
  [134, 152],
]);
const linkIdMap = new Map([
  [248, 292],
  [249, 293],
  [250, 294],
  [252, 295],
  [253, 296],
  [254, 297],
  [255, 298],
  [257, 299],
]);
const positions = new Map([
  [147, [740, 4950]],
  [148, [1220, 4940]],
  [149, [740, 5090]],
  [150, [1530, 4950]],
  [151, [2010, 4940]],
  [152, [2010, 5090]],
]);

const mapLinkId = (id) => (id == null ? id : linkIdMap.get(id) ?? id);
const maxOrder = Math.max(...workflow.nodes.map((node) => Number(node.order) || 0));

for (const [index, templateNode] of templateNodes.entries()) {
  const next = clone(templateNode);
  next.id = nodeIdMap.get(templateNode.id);
  next.pos = positions.get(next.id);
  next.order = maxOrder + index + 1;

  for (const input of next.inputs ?? []) {
    input.link = mapLinkId(input.link);
  }
  for (const output of next.outputs ?? []) {
    output.links = output.links?.map(mapLinkId) ?? output.links;
  }

  if (next.type === "PrimitiveBoolean") {
    next.inputs[0].link = null;
  }

  workflow.nodes.push(next);
}

const addedLinks = [
  [292, 141, 0, 147, 0, "MODEL"],
  [293, 141, 0, 148, 0, "MODEL"],
  [294, 147, 0, 148, 1, "MODEL"],
  [295, 149, 0, 148, 2, "BOOLEAN"],
  [296, 148, 0, 150, 0, "MODEL"],
  [297, 148, 0, 151, 0, "MODEL"],
  [298, 150, 0, 151, 1, "MODEL"],
  [299, 152, 0, 151, 2, "BOOLEAN"],
];
workflow.links.push(...addedLinks);

unet.outputs[0].links = unet.outputs[0].links.filter((linkId) => linkId !== 252);
turboSwitch.outputs[0].links = [292, 293];
schedulerLink[1] = 151;
guiderLink[1] = 151;

const spectrumSwitch = workflow.nodes.find((node) => node.id === 151);
spectrumSwitch.outputs[0].links = [252, 288];

const nextGroupId = Math.max(0, ...(workflow.groups ?? []).map((group) => Number(group.id) || 0)) + 1;
workflow.groups ??= [];
workflow.groups.push({
  id: nextGroupId,
  title: "Sage / Spectrum 双开关（新手只改这里）",
  bounding: [700, 4840, 1610, 650],
  color: "#3f789e",
  flags: {},
});

workflow.id = randomUUID();
workflow.revision = 0;
workflow.last_node_id = 152;
workflow.last_link_id = 299;

await writeFile(outputPath, JSON.stringify(workflow), "utf8");

console.log(
  JSON.stringify(
    {
      outputPath,
      workflowId: workflow.id,
      nodes: workflow.nodes.length,
      links: workflow.links.length,
      addedNodes: templateNodes.map((node) => ({
        id: nodeIdMap.get(node.id),
        type: node.type,
      })),
      switches: [
        { title: "Boolean (启用 SageAttention)", default: false },
        { title: "Boolean (启用 Spectrum)", default: false },
      ],
    },
    null,
    2,
  ),
);
