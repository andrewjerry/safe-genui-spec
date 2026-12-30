import { validateViewSpec, resolveTree } from "../dist/index.js";

const validSpec = {
  title: "Service Health",
  tree: {
    component: "Card",
    props: { title: "Service Health" },
    children: [
      {
        component: "Stat",
        props: { label: "Services", value: { $bind: "$count(services)" } },
      },
      {
        $each: "services",
        template: {
          component: "Stack",
          props: { direction: "horizontal", gap: "sm" },
          children: [
            { component: "Text", props: { text: { $bind: "$item.name" } } },
            {
              $if: "$item.healthy",
              then: { component: "Badge", props: { text: "healthy", variant: "default" } },
              else: { component: "Badge", props: { text: "degraded", variant: "destructive" } },
            },
          ],
        },
      },
    ],
  },
};

const data = {
  services: [
    { name: "api.example.com", healthy: true },
    { name: "worker.example.com", healthy: false },
  ],
};

const validIssues = validateViewSpec(validSpec);
if (validIssues.length > 0) {
  console.error("Unexpected validation issues:", validIssues);
  process.exit(1);
}

const resolved = await resolveTree(validSpec.tree, data);
console.log("Valid spec resolved children:", resolved.children.length);
console.log("Stat value:", resolved.children[0].props.value);
console.log("First service badge:", resolved.children[1].children[1].props.text);
console.log("Second service badge:", resolved.children[2].children[1].props.text);

const badScheme = ["java", "script:"].join("");
const adversarialSpec = JSON.parse(
  JSON.stringify({
    title: "Adversarial",
    tree: {
      component: "constructor",
      children: [
        {
          component: "Link",
          props: { label: "click", href: `${badScheme}alert(1)` },
        },
      ],
    },
  }),
);
const protoSpec = JSON.parse(
  '{"title":"Proto","tree":{"component":"Text","props":{"text":"x","__proto__":{"polluted":true}}}}',
);

const advIssues = validateViewSpec(adversarialSpec);
const protoIssues = validateViewSpec(protoSpec);
const badUrlResolved = await resolveTree(
  { component: "Link", props: { label: "click", href: { $bind: "url" } } },
  { url: `${badScheme}alert(1)` },
);

console.log("Adversarial component rejected:", advIssues.map((i) => i.keyword).join(", "));
console.log("Prototype prop rejected:", protoIssues.map((i) => i.keyword).join(", "));
console.log("Dynamic unsafe URL resolved to:", badUrlResolved.component, "-", badUrlResolved.error);
