// Education content pack: mentor dialogue (Dr. June Marlowe) + Field Notes,
// regenerated from the corrected stratigraphy pack (mentor-dialogue.md +
// field-notes.json in breaking-ground-support/education). Ages and layers
// follow the corrected column: Hell Creek (66-68 Ma) over Djadochta-equivalent
// shale (71-75 Ma) over seaway limestone (85-90 Ma, marine only) over the
// Morrison Formation (150-155 Ma) across a major unconformity.
export const MENTOR = "Dr. June Marlowe";
export interface MentorBeat { trigger: string; title: string; lines: string[]; learned: string }
export const MENTOR_BEATS: Record<string, MentorBeat> = {
 "welcome": {
  "trigger": "welcome",
  "title": "Welcome to the Dig",
  "lines": [
   "Morning. I'm June Marlowe — I run this camp, and for the next while, you're my digger. Ground rules are simple.",
   "Read the earth like a book. Every layer down is a page further back in time — deeper means older, and each layer is a different world that got buried.",
   "Dig slow, brush slower. A fossil survived millions of years in that ground. Let's not be the thing that finally breaks it.",
  ],
  "learned": "In undisturbed ground, deeper layers are older — the whole dig is a timeline you descend through."
 },
 "enter_layer:topsoil": {
  "trigger": "enter_layer:topsoil",
  "title": "Topsoil",
  "lines": [
   "That's topsoil — the living skin of the place. Roots, worms, last year's leaves, all still breaking down.",
   "You'll find the odd shed tooth or bone fragment up here, but nothing survives long. Scavengers, weather, and roots chew up bone before it can ever be buried.",
   "A fossil needs a burial, and a fast one. Up here, nothing gets buried — it gets recycled.",
  ],
  "learned": "Topsoil is too young and too active for fossilization; bone is destroyed before it can be buried."
 },
 "enter_layer:sediment": {
  "trigger": "enter_layer:sediment",
  "title": "Sediment",
  "lines": [
   "Feel that change? Compact sediment now — old river mud and flood silt, pressed down over centuries.",
   "This is where it starts. A carcass on a floodplain gets covered by the next flood's mud, sealed away from scavengers and air. Burial is step one of becoming a fossil.",
   "This is Hell Creek ground — the last of the dinosaur worlds, sixty-six to sixty-eight million years back. Triceratops, the ankylosaur, and the rex himself all walked this floodplain.",
  ],
  "learned": "Rapid burial in river sediment is the first step of fossilization — it protects bone from scavengers and decay."
 },
 "enter_layer:sandstone": {
  "trigger": "enter_layer:sandstone",
  "title": "Sandstone",
  "lines": [
   "Sandstone. You're digging through an ancient river channel — sand that water laid down grain by grain, then cemented into rock.",
   "Dissolved minerals in the groundwater acted like glue between the grains. That's why it rings under the pick instead of crumbling.",
   "Rivers moved bones, sorted them, buried them in their channels. This is the workhorse layer — triceratops, ankylosaurs, and the rex himself come out of rock like this.",
  ],
  "learned": "Sandstone is cemented ancient river sand, and river channels are prime places for bones to be buried and preserved."
 },
 "enter_layer:shale": {
  "trigger": "enter_layer:shale",
  "title": "Shale",
  "lines": [
   "Careful now — shale. Fine mud that settled in ponds between desert dunes, then got squeezed into sheets thinner than pages.",
   "Fine mud is gentle. It settles around the smallest, hollowest bones without crushing them, and seals out the oxygen that feeds decay. And when a dune collapsed, it buried things in a heartbeat.",
   "That's the only reason our little raptor survived at all. This desert is older than the rex's world — seventy-one to seventy-five million years — and we haven't even left the Cretaceous yet. Split the shale, don't smash it.",
  ],
  "learned": "Shale's fine, low-oxygen pond mud preserves delicate, hollow bones that coarser rock would destroy."
 },
 "enter_layer:limestone": {
  "trigger": "enter_layer:limestone",
  "title": "Limestone",
  "lines": [
   "Limestone — and that means you're standing in an ancient sea. This rock is mostly the shells and lime mud of marine life, piled up and turned to stone.",
   "It's hard going, I know. Pick and hammer work. But hard rock protects what's inside it.",
   "And what's inside it is the sea itself — shells, ammonites, fish. No dinosaurs in this bed, digger. This water ran eighty-five to ninety million years back, older than the whole rex world above us. Nothing with legs ever swam into this rock.",
  ],
  "learned": "Limestone forms from shells and lime mud in ancient shallow seas; this seaway bed (85–90 Ma) holds marine fossils only — no dinosaurs."
 },
 "enter_layer:deep deposits": {
  "trigger": "enter_layer:deep deposits",
  "title": "Deep Deposits",
  "lines": [
   "Stop a second and just look at the wall. You've dug past every younger world on this site. This is the oldest ground we have.",
   "To get here you crossed a surface where tens of millions of years are simply missing — an unconformity. That's why everything changes below it.",
   "This is the Morrison: Jurassic river plains, a hundred and fifty million years back. Stegosaur and brachiosaur country — giants older than the rex's whole world, twice over. Dig like the rock is watching you. It is.",
  ],
  "learned": "The deepest beds are the Morrison Formation (150–155 Ma), the oldest on the site, reached across a major unconformity and holding the Jurassic giants."
 },
 "first_bone_strike": {
  "trigger": "first_bone_strike",
  "title": "First Bone Strike — Permineralization",
  "lines": [
   "Hear that? That thunk isn't rock. Stop digging and get your brush.",
   "What you're touching isn't really bone anymore. Groundwater crept through it for ages carrying dissolved minerals, and those minerals crystallized inside every pore and cell space.",
   "It's bone turned to stone from the inside — heavier than it ever was in life, and far tougher. That's the only reason it's still here.",
  ],
  "learned": "Permineralization — groundwater minerals crystallize inside buried bone's pores, turning it to stone."
 },
 "first_extract": {
  "trigger": "first_extract",
  "title": "First Extraction — Why Careful Work Matters",
  "lines": [
   "Before you lift it — look at it. Which way it lies, what it's touching, how deep. Photograph it in your head, because the moment it moves, that information is gone.",
   "A bone out of the ground with no record of where it lay is just a pretty rock. Its position is half the science: it tells us how the animal died, what the river did, what world it lived in.",
   "Slow hands. The fossil waited sixty-six million years. It can wait for you to do this right.",
  ],
  "learned": "A fossil's position and context are scientific data; careless extraction destroys information no lab can recover."
 },
 "find_mold_cast": {
  "trigger": "find_mold_cast",
  "title": "Mold and Cast",
  "lines": [
   "Now this is a lovely thing. The shell itself rotted away completely — what's left is the hollow it pressed into the mud. That's a mold.",
   "Later, sediment and minerals filled that hollow, and hardened into an exact copy of the original. That's the cast.",
   "So sometimes the fossil isn't the creature at all. It's the creature's shape, kept twice — once as a hole, once as the stone that filled it.",
  ],
  "learned": "A mold is the hollow left by a decayed organism; a cast is the mineral filling that copies its shape."
 },
 "find_mineral": {
  "trigger": "find_mineral",
  "title": "Mineralization — Mineral Finds",
  "lines": [
   "See the color and the weight on that? That's replacement. The original bone didn't just get filled — it got swapped, molecule by molecule, for silica and iron minerals.",
   "Iron gives you those reds and oranges. Silica can turn bone almost glassy — some fossils elsewhere in the world come out as opal, gemstone with a dinosaur inside.",
   "Same animal, same shape, brand-new material. The rock kept the blueprint and rebuilt it in stone.",
  ],
  "learned": "In mineral replacement, the original bone material is dissolved and rebuilt molecule-by-molecule as silica, calcite, or iron minerals."
 },
 "find_fault": {
  "trigger": "find_fault",
  "title": "The Fault — Reading the Offset",
  "lines": [
   "See how the bands step sideways? Same layers on both sides of that break — but on the far side, everything sits deeper. That's a fault.",
   "The ground tore here once, and one whole side slid down. Every layer it cuts moved by the same amount. That's the rule, and it's how you read it.",
   "Match the bands across the break and the offset tells you exactly how far the earth moved. The layers aren't lying to you, digger. They're just standing at two heights.",
  ],
  "learned": "A fault offsets every layer it cuts by the same amount; matching the layers across the break measures how far the ground moved."
 },
 "find_dike": {
  "trigger": "find_dike",
  "title": "The Dike — Cross-Cutting",
  "lines": [
   "That dark wall slicing across the beds? That's no layer. That's a dike — molten rock that forced its way up through cracks and froze solid there.",
   "Anything that cuts across layers is younger than every layer it cuts. So this is the youngest rock on the site, whatever depth you find it at.",
   "Feel the rim where it touches the beds — baked hard and off-color. It cooked the rock it touched. And nothing fossilizes in molten rock, so save your brush; there's nothing living's left inside it.",
  ],
  "learned": "Cross-cutting relationships — a dike is younger than every layer it slices, it bakes the rock it touches, and it holds no fossils."
 },
 "find_vein": {
  "trigger": "find_vein",
  "title": "The Vein — Healed Cracks",
  "lines": [
   "See that bright seam filling the crack? Quartz and calcite, grown right there in the fracture. That crack is healed — the stone filled its own wound.",
   "Cracks are plumbing. Groundwater ran through fractures like this one carrying dissolved minerals, and left them behind in the cracks as veins.",
   "Same water, same minerals that turned our bones to stone. And mind the fossils near a fissure — the cracking that opened it usually broke them first.",
  ],
  "learned": "Mineral veins are healed cracks, younger than the rock around them; the same groundwater that filled them permineralized the fossils."
 },
 "identify:tyrannosaurus-rex": {
  "trigger": "identify:tyrannosaurus-rex",
  "title": "Tyrannosaurus rex",
  "lines": [
   "That's him. Tyrannosaurus rex. Twelve meters of predator, and the skull alone outweighs you.",
   "He lived sixty-six to sixty-eight million years ago, at the very end of the Cretaceous, on floodplains of rivers and forests — the world we call Hell Creek.",
   "Those teeth were built to crush bone, not slice it. And his kind vanished in the extinction that closed the age of dinosaurs, so he is quite literally the last of the giants.",
  ],
  "learned": "T. rex (66–68 Ma, Late Cretaceous) was a bone-crushing apex predator of the Hell Creek floodplains, alive at the very end of the dinosaurs."
 },
 "identify:triceratops": {
  "trigger": "identify:triceratops",
  "title": "Triceratops",
  "lines": [
   "Triceratops — and mind that frill, the rim is thin as a plate. Eight meters of herbivore wearing its shield and three horns up front.",
   "Same world as the rex, sixty-six to sixty-eight million years ago, same Hell Creek floodplains. Those two met in life, I promise you. The horns weren't decoration.",
   "It cropped plants with that parrot beak and ground them with batteries of teeth. A herd animal, most likely — safety in numbers when tyrannosaurs are neighbors.",
  ],
  "learned": "Triceratops (66–68 Ma) shared the Hell Creek world with T. rex; its frill, horns, and beak were feeding and defense gear."
 },
 "identify:stegosaurus": {
  "trigger": "identify:stegosaurus",
  "title": "Stegosaurus",
  "lines": [
   "Stegosaurus — now you're holding real antiquity. A hundred and fifty to a hundred and fifty-five million years old, Late Jurassic, from the great Morrison river plains.",
   "Nine meters long, plates up its back, four spikes on the tail — that tail weapon even has a name now, the thagomizer. One fossil allosaur was found with a tail-spike wound clean through it.",
   "And that enormous body ran on a brain the size of a walnut. Didn't stop it thriving for millions of years. Size isn't everything — ask the plates; we're still arguing about what they were for.",
  ],
  "learned": "Stegosaurus (150–155 Ma, Late Jurassic, Morrison Formation) was far older than the Cretaceous giants; its plates and thagomizer tail spikes are still debated science."
 },
 "identify:velociraptor": {
  "trigger": "identify:velociraptor",
  "title": "Velociraptor",
  "lines": [
   "Easy, easy — brush only from here. Velociraptor, and forget the films: this animal was the size of a big turkey, maybe fifteen kilos.",
   "Seventy-one to seventy-five million years ago, in the dunes of a Mongolian desert. It was feathered, fast, and carried that famous sickle claw raised off the ground on each foot, kept sharp like a switchblade.",
   "One was found fossilized mid-fight with another dinosaur, both killed by a collapsing dune. The desert buried them in a heartbeat — that's why bones this hollow and thin survived at all.",
  ],
  "learned": "Velociraptor (71–75 Ma) was a small, feathered desert predator; rapid dune burial preserved its fragile hollow bones."
 },
 "identify:brachiosaurus": {
  "trigger": "identify:brachiosaurus",
  "title": "Brachiosaurus",
  "lines": [
   "Brachiosaurus. Take a step back — no, take ten. This animal was twenty-two meters long, and its front legs were longer than its back ones, so it stood like a giraffe the size of a building.",
   "A hundred and fifty to a hundred and fifty-four million years ago, Jurassic floodplains, browsing treetops nobody else could reach. Its nostrils sat on top of its head, and its bones were honeycombed with air sacs to keep that enormous frame light.",
   "Sauropod skulls almost never survive — they detach and scatter. If ours is here, you are having a very good season.",
  ],
  "learned": "Brachiosaurus (150–154 Ma, Late Jurassic) was a 22 m giraffe-stanced sauropod with air-sac-lightened bones; its skulls are rarely preserved."
 },
 "identify:ankylosaurus": {
  "trigger": "identify:ankylosaurus",
  "title": "Ankylosaurus",
  "lines": [
   "Ankylosaurus — the walking fortress. Eight meters, low and wide, and half of what you'll dig isn't skeleton at all: it's armor that grew inside its skin.",
   "Those plates are osteoderms, bone in the skin, same world and same age as the rex — sixty-six to sixty-eight million years, Hell Creek. Even its eyelids had bone in them.",
   "And at the end of that tail, a club of solid bone that could swing hard enough to break a tyrannosaur's ankle. Dig the armor gently anyway. Fortress or not, it's fragile now.",
  ],
  "learned": "Ankylosaurus (66–68 Ma) carried skin-grown bone armor (osteoderms) and a tail club — defense evolved for a world shared with T. rex."
 },
 "complete_skeleton:tyrannosaurus-rex": {
  "trigger": "complete_skeleton:tyrannosaurus-rex",
  "title": "The King, Complete",
  "lines": [
   "Come here. Stand where I'm standing and look at it. Skull to tail tip — all eighteen bones. That's a tyrannosaur, whole, out of the channel sandstone.",
   "In the real world, a near-complete rex is a once-in-a-career find. Museums are built around single animals like this. People will come a long way just to stand where you're standing.",
   "Sixty-six million years it waited in the dark, and you read the layers right, dug patient, and brushed when it mattered. That's not luck, digger. That's fieldcraft.",
  ],
  "learned": "A complete T. rex is a career-defining, museum-grade discovery — the reward for reading layers and excavating with care."
 },
};
export interface FieldNote { id: string; topic: string; title: string; body: string; unlockTrigger: string }
export const FIELD_NOTES: FieldNote[] = [
 {
  "id": "superposition",
  "topic": "Layers",
  "title": "The Law of Superposition",
  "body": "In a stack of undisturbed sedimentary rock, each layer is older than the one above it and younger than the one below. Sediment settles out of water or air and hardens in sequence, so the bed at the bottom had to be there first. This simple rule, recognized by Nicolas Steno in the 1600s, is how geologists read time without a single date: dig down through a cliff face and you walk backwards through history, one buried world at a time.",
  "unlockTrigger": "enter_layer:sediment"
 },
 {
  "id": "original-horizontality",
  "topic": "Layers",
  "title": "Original Horizontality",
  "body": "Sediment settles under gravity, so it accumulates in flat, horizontal sheets. A river does not lay mud down on a slope; it ponds and levels. That means when you find sedimentary layers tilted, folded, or broken, something moved them after they formed — an earthquake, a mountain range rising, slow pressure over millions of years. Flat layers are the rock's original handwriting. Distorted layers are the edits history made afterwards, and reading both tells you the full story.",
  "unlockTrigger": "enter_layer:sandstone"
 },
 {
  "id": "unconformities",
  "topic": "Layers",
  "title": "Unconformities: The Missing Pages",
  "body": "Sometimes one layer sits on another with a worn, eroded surface between them, and whole chapters of time are simply gone. That gap is an unconformity: a period when no sediment accumulated, or when erosion stripped away beds that once existed. The rock record is not a complete book — it is a book with pages torn out. At the great unconformity deep in this site, some sixty million years are missing at a single surface. Fossils above and below an unconformity can be far apart in age even though they lie close together in the ground.",
  "unlockTrigger": "enter_layer:deep deposits"
 },
 {
  "id": "limestone-ancient-seas",
  "topic": "Layers",
  "title": "Limestone: Rock Made of Seas",
  "body": "Limestone begins as life. In warm, shallow seas, countless organisms — shellfish, corals, and microscopic plankton — build shells and skeletons from calcium carbonate. When they die, their remains rain onto the seafloor as shell gravel and lime mud. Buried and compacted, that sediment cements into limestone. Finding limestone far inland, or high in mountains, means an ocean once stood there. Its fossils are usually the sea creatures themselves, preserved in the very sediment their bodies created.",
  "unlockTrigger": "enter_layer:limestone"
 },
 {
  "id": "shale-delicate-preservation",
  "topic": "Layers",
  "title": "Why Shale Keeps Delicate Things",
  "body": "Shale starts as mud in quiet water — desert ponds pooled between dunes, lake bottoms, still lagoons — where particles finer than sand settle slowly and evenly. That gentleness matters. Fine mud drapes over a carcass without crushing it, and stagnant bottom water holds almost no oxygen, so bacteria and scavengers barely work. Delicate bones, feathers, even skin impressions can survive in shale that would be destroyed in coarse, oxygen-rich sediment. Split shale along its layers and you open pages, not rubble.",
  "unlockTrigger": "enter_layer:shale"
 },
 {
  "id": "cross-cutting-relationships",
  "topic": "Layers",
  "title": "Cross-Cutting Relationships",
  "body": "When one rock cuts across another, the cutter is always younger. A dike of once-molten rock slicing through layered sediment could only intrude after those layers existed to be cut — the layers had to be there first. The same logic dates faults and mineral veins. Cross-cutting is one of geology's most reliable clocks because it needs no chemistry, only sequence: whatever does the cutting came last. So a dark dike crossing beds of any age is younger than all of them, and the baked rim along its edges marks where its heat scarred the older rock.",
  "unlockTrigger": "find_dike"
 },
 {
  "id": "faults-reading-the-offset",
  "topic": "Layers",
  "title": "Faults: Reading the Offset",
  "body": "A fault is a fracture along which the ground has moved. One side slides up or down, carrying its whole stack of layers with it, so the same bed appears at two different depths on either side of the break. The movement, called the throw, is identical for every layer the fault cuts — deep beds and shallow beds shift by exactly the same amount. That consistency is the tool: match each layer to itself across the fault, measure the step between them, and you have measured how far the earth moved, long after the shaking stopped.",
  "unlockTrigger": "find_fault"
 },
 {
  "id": "burial-and-anoxic-preservation",
  "topic": "Fossilization",
  "title": "Burial and the Breathless Deep",
  "body": "A dead animal on open ground is food: scavengers scatter it, bacteria rot it, weather cracks it, usually within weeks. Fossilization needs that destruction interrupted. A flood dumping mud, a dune collapsing, ash falling — rapid burial cuts the carcass off from the surface world. Below, in sediment where oxygen cannot reach, decay slows to a crawl. These oxygen-starved, or anoxic, conditions are why the best fossils come from sudden burials. Every great specimen began as a race the sediment won.",
  "unlockTrigger": "first_fossil_found"
 },
 {
  "id": "permineralization",
  "topic": "Fossilization",
  "title": "Permineralization: Stone Growing in Bone",
  "body": "Bone is full of tiny spaces — pores, blood-vessel channels, cell cavities. Once buried, groundwater seeps through those spaces carrying dissolved minerals such as silica, calcite, and iron. Over thousands to millions of years the minerals crystallize inside the bone, filling it like plaster poured into a sponge. The result is permineralized fossil: the original structure intact, but now heavy, dense, and partly stone. Most dinosaur bone you will ever hold is permineralized — that is why it feels like rock.",
  "unlockTrigger": "first_bone_strike"
 },
 {
  "id": "carbonization",
  "topic": "Fossilization",
  "title": "Carbonization: Fossils as Films",
  "body": "Not every fossil is bone turned to stone. When a soft organism — a leaf, a fish, a feathered dinosaur — is buried in fine sediment, pressure and heat slowly drive off its hydrogen, oxygen, and nitrogen. What remains is a thin film of nearly pure carbon, a dark silhouette of the original pressed into the rock. Carbonization preserves things mineralization cannot: feathers, skin texture, leaves, soft bodies. The fossil is not the organism's substance, but its shadow, kept in carbon.",
  "unlockTrigger": "find_carbon_film"
 },
 {
  "id": "mold-and-cast",
  "topic": "Fossilization",
  "title": "Molds and Casts",
  "body": "Sometimes the organism itself vanishes entirely. A shell buried in mud may dissolve away completely, leaving a hollow in the hardened sediment shaped exactly like it — a mold. If that hollow later fills with fresh sediment or minerals that harden, the filling is a cast: a natural replica of the original, inside and out. Neither fossil contains any of the animal. Yet between the mold's inner detail and the cast's outer form, the creature's shape survives perfectly.",
  "unlockTrigger": "find_mold_cast"
 },
 {
  "id": "mineral-replacement",
  "topic": "Mineralization",
  "title": "Mineral Replacement: Swapped Molecule by Molecule",
  "body": "Replacement goes further than filling pores. Here groundwater dissolves the original material of a bone or shell while simultaneously depositing a new mineral in its place, molecule by molecule, so faithfully that microscopic structure survives the swap. Silica produces glassy, sometimes opalized fossils; calcite gives clean, pale specimens; iron minerals such as pyrite can coat a fossil in metallic gold. The fossil you hold may contain none of the animal's original substance — only its architecture, rebuilt in stone.",
  "unlockTrigger": "find_mineral"
 },
 {
  "id": "groundwater-mineral-courier",
  "topic": "Mineralization",
  "title": "Groundwater: The Mineral Courier",
  "body": "Every mineralized fossil is groundwater's work. Rain sinks into the earth and, traveling slowly through buried sediment, dissolves minerals from the rock it passes — silica from sand, calcium carbonate from limestone, iron from rust-red beds. Reaching a buried bone, the water delivers its cargo: minerals precipitate into pores and replace tissue. Change the water's chemistry and you change the fossil — iron stains bones red and orange, silica makes them dense and glassy, calcite keeps them pale.",
  "unlockTrigger": "extract_mineralized_bone"
 },
 {
  "id": "mineral-veins-healed-cracks",
  "topic": "Mineralization",
  "title": "Mineral Veins: Healed Cracks",
  "body": "A mineral vein is a crack that healed with stone. Fractures channel groundwater, and water moving through rock carries dissolved minerals — silica, calcium carbonate, iron. Where flow slows inside a fracture, those minerals crystallize on the crack walls, growing inward until the fissure is sealed with quartz or calcite. A vein is therefore younger than the rock it fills: the crack had to exist first. The same plumbing permineralized this site's bones, and it explains a common heartbreak — fossils near fissures are often found cracked or slightly displaced along the fracture.",
  "unlockTrigger": "find_vein"
 },
 {
  "id": "species-tyrannosaurus-rex",
  "topic": "Species",
  "title": "Tyrannosaurus rex — The Last King",
  "body": "Tyrannosaurus rex lived 66 to 68 million years ago, in the final chapter of the Late Cretaceous, on the river floodplains of what is now Montana and the Dakotas — the Hell Creek world. Twelve meters long, it hunted with the strongest bite of any known land animal, strong enough to crush bone, which it swallowed and digested for extra nutrition. It shared its forests with Triceratops and Ankylosaurus, and its kind disappeared in the mass extinction 66 million years ago that ended the reign of the non-bird dinosaurs.",
  "unlockTrigger": "identify:tyrannosaurus-rex"
 },
 {
  "id": "species-triceratops",
  "topic": "Species",
  "title": "Triceratops — Shield and Horns",
  "body": "Triceratops lived 66 to 68 million years ago in the same Hell Creek floodplains as its predator, T. rex. This eight-meter herbivore carried the largest skull of any land animal of its time, much of it a solid bony frill, plus two long brow horns and a parrot-like beak for cropping tough plants. Its jaws held batteries of self-sharpening teeth for grinding vegetation. Whether the frill was mainly armor, display, or both is still argued — the horns, at least, were certainly weapons.",
  "unlockTrigger": "identify:triceratops"
 },
 {
  "id": "species-stegosaurus",
  "topic": "Species",
  "title": "Stegosaurus — The Plated Elder",
  "body": "Stegosaurus lived 150 to 155 million years ago in the Late Jurassic, tens of millions of years before T. rex existed, on the river plains preserved in the Morrison Formation of the American West. Nine meters long, it carried two offset rows of bony plates along its back — possibly for display or temperature control; the debate continues — and four tail spikes, the 'thagomizer,' a genuine weapon: a fossil Allosaurus bone bears a puncture matching one. Its brain, famously, was about the size of a walnut.",
  "unlockTrigger": "identify:stegosaurus"
 },
 {
  "id": "species-velociraptor",
  "topic": "Species",
  "title": "Velociraptor — Small, Feathered, Lethal",
  "body": "Velociraptor lived 71 to 75 million years ago in the Late Cretaceous, in the dune fields of Mongolia's Gobi Desert, preserved in the Djadochta deposits. The real animal was about two meters long, much of it tail, and weighed roughly as much as a large turkey. It was covered in feathers, with quill knobs on its forearm bones proving it. Its famous sickle claw, held raised on each foot, was a slashing weapon. One celebrated fossil shows a Velociraptor locked in combat with a Protoceratops, both buried mid-fight.",
  "unlockTrigger": "identify:velociraptor"
 },
 {
  "id": "species-brachiosaurus",
  "topic": "Species",
  "title": "Brachiosaurus — The Giraffe Giant",
  "body": "Brachiosaurus lived 150 to 154 million years ago in the Late Jurassic, on Morrison Formation floodplains. At about twenty-two meters long, it was built unlike other sauropods: its front legs were longer than its hind legs, holding its shoulders high and its long neck in a giraffe-like stance for browsing treetops. Its nostrils sat atop a crest on its skull, and its vertebrae were honeycombed with air sacs, lightening an enormous frame. Sauropod skulls detach easily after death, so complete ones are exceptionally rare.",
  "unlockTrigger": "identify:brachiosaurus"
 },
 {
  "id": "species-ankylosaurus",
  "topic": "Species",
  "title": "Ankylosaurus — The Walking Fortress",
  "body": "Ankylosaurus lived 66 to 68 million years ago in the Hell Creek world of the Late Cretaceous. Eight meters long, low and extremely wide, it was armored with osteoderms — bones that grew within its skin — covering its back, neck, and even its eyelids. Its tail ended in a massive club of fused bone, swung by stiffened tail vertebrae and strong enough, researchers calculate, to break the ankle of an attacking tyrannosaur. It cropped low plants with a small beak and let the armor handle everything else.",
  "unlockTrigger": "identify:ankylosaurus"
 },
];
