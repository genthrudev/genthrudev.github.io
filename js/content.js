// All the text on the site lives here — edit this file to update your portfolio.
// Anything wrapped in <em class="edit">…</em> is a placeholder to replace.
//
// VIDEOS: every "work" is shown in two places — on the screen the knight walks
// up to at that island, and in the WORKS theatre (prev / next with glitch
// transitions). Until you add footage they show a "NO FOOTAGE YET" placeholder.
// Add one line per project, e.g.:
//     video: "videos/gatebound.mp4",
// (put the .mp4 in a /videos folder next to index.html; it plays muted on loop).

export const REGIONS = [
  {
    key: "cliff",
    type: "hero",
    name: "Dragon's Cliff",
    kicker: "Welcome, traveler",
  },
  {
    key: "keep",
    type: "work",
    name: "Neon Citadel",
    title: "Gatebound",
    desc: "Sword combat game — hit detection, combo chains and VFX-driven attacks that feel heavy and responsive.",
    details: '<em class="edit">[Edit: your role, what you built, team size and results — e.g. "Solo scripter. Built the combat framework, hitboxes and ability system."]</em>',
    tags: ["Luau", "Combat", "VFX"],
    visit: "#",
  },
  {
    key: "theatre",
    type: "work",
    name: "The Bard's Theatre",
    title: "Roblox Story Animations",
    desc: "Cinematic Roblox-style story shorts — animated, lit and rendered in Blender.",
    details: '<em class="edit">[Edit: channel name, views, tools and your pipeline.]</em>',
    tags: ["Blender", "Animation", "Storytelling"],
    visit: "#",
  },
  {
    key: "dungeon",
    type: "work",
    name: "The Shadow Gate",
    title: 'Leveling RPG <em class="edit">[rename]</em>',
    desc: "Dungeon gates, progression systems and boss encounters.",
    details: '<em class="edit">[Edit: rename this project and describe the systems you built.]</em>',
    tags: ["Systems", "Progression", "UI"],
    visit: "#",
  },
  {
    key: "forge",
    type: "work",
    name: "The Forge",
    title: "Tools & Pipelines",
    desc: "Custom tools I forge to ship faster — LIMBO, Ghostwriter and more.",
    details: '<em class="edit">[Edit: what each tool does and who uses it.]</em>',
    tags: ["TypeScript", "Automation", "AI"],
    visit: "https://github.com/genthrudev",
  },
  {
    key: "camp",
    type: "about",
    name: "Warrior's Camp",
    title: "The Warrior",
    bio: "I'm GenthruDev — a Roblox developer who builds worlds you can feel. I script combat and gameplay systems in Luau and animate in Blender — from the first hitbox to the final cutscene.",
    stats: [
      ["1", "Game in development"],
      ["—", "Games shipped"],
      ["—", "Total visits"],
    ],
    skills: [
      ["Luau Scripting", 90],
      ["Combat & Gameplay Systems", 85],
      ["Blender Animation", 80],
      ["UI / UX in Roblox", 70],
      ["VFX & Polish", 75],
    ],
  },
  {
    key: "roost",
    type: "contact",
    name: "Dragon's Roost",
    title: "Send a Raven",
    text: "Got a quest? Open for commissions, collabs and studio roles — combat, gameplay systems, UI and animation. Rates on request; message me on Discord or email.",
    links: [
      { label: "GitHub", href: "https://github.com/genthrudev" },
      { label: "Discord · genthrudev", href: "https://discord.com/app" },
      { label: "Roblox", href: "https://www.roblox.com/users/11858704544/profile" },
      { label: "Email Me", href: "mailto:genthrudev@gmail.com", primary: true },
    ],
  },
];
