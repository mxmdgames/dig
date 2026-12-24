// Slice story content — ChatGPT story consult, 2026-12-23
// (~/workspace/breaking-ground-support/ai-consults/chatgpt-story-2026-12-23.md).
// Text is used VERBATIM from that consult for Marlowe's lines, the field
// notebook entries, and the published catalog entry. These beats are
// TEXT/subtitle content for now; voicing is a later step. Do not edit the
// wording — wording changes go back through the story source.
//
// Direction note (from the consult): Marlowe gives one useful observation
// and lets the player notice things; she never narrates the player's
// actions back. Pacing (adopted): session 1 ends on the small discovery
// with the specimen safely supported — jacketing completion, prep and
// display are later milestones, presented as such by the objective flow.

export interface StoryBeat {
  trigger: string;
  title: string;
  lines: string[];
  learned: string;
}

const B = (trigger: string, title: string, line: string, learned = ""): StoryBeat =>
  ({ trigger, title, lines: [line], learned });

export const STORY_BEATS: StoryBeat[] = [
  B("story:first_float", "First float",
    "Don't pick it up just yet. Have a look at where it came from. The ground tells you things the bone can't.",
    "Float is displaced material — its original position is uncertain."),
  B("story:grid", "The mapping grid",
    "Give everything a position before you move anything. A bone without a location is a much smaller piece of evidence.",
    "Record orientation, position, scale, and context before removing material."),
  B("story:first_contact", "First contact",
    "Stop there. That's bone. See how the color and texture change? Put the tool down. We'll work around it."),
  B("story:too_fast", "Working too fast",
    "Easy. You're excavating sediment, not racing it. A damaged edge doesn't grow back."),
  B("story:crack", "The crack",
    "There's your natural break. Follow it with your eyes first. We need to know where the bone ends and the fracture begins."),
  B("story:consolidant", "Consolidant",
    "Just enough to stabilize the surface. Let it soak in. Consolidant isn't glue for making a bad day disappear.",
    "Consolidant stabilizes fragile material; it is not a substitute for mechanical support."),
  B("story:trench", "Trench and undercut",
    "Give the jacket room underneath. Leave enough supporting sediment that the bone isn't carrying its own weight.",
    "Retain adequate matrix support while preparing the block for turning."),
  B("story:flip", "The flip",
    "All right. Together, slowly. Keep the support under it. There. Now we can see what the underside has been hiding."),
  B("story:lab_arrival", "The preparation lab",
    "Fieldwork is finished. Now we find out what we actually brought home. Keep the jacket intact until we're ready."),
  B("story:scribe", "The air scribe",
    "Small bites. Keep the point away from the fossil. You're removing the matrix, not carving the bone.",
    "The air scribe is a controlled pneumatic tool — not right for every bone or matrix."),
  B("story:clean_bone", "Clean bone",
    "Well, there you are. Take a moment. Then photograph it, measure it, and write down what you can actually see."),
  B("story:museum", "On display",
    "Not a complete animal. Not even close. But it's a real piece of one, and we've kept its story with it."),
  B("story:published", "Published",
    "Published. Someone else can check our work now. That's rather the point.",
    "Report observable evidence and limitations."),
  // From the consult's first-session arc (16:00 small discovery and
  // 17:00 session close) — verbatim lines, fired as milestones, not gates.
  B("story:discovery", "A new edge",
    "There. That's worth recording."),
  B("story:session_close", "Enough for today",
    "Good work. We know a little more than we did this morning. That's enough for today."),
];

/** The six field-notebook entries, verbatim. `milestone` is the slice
 *  event that writes the entry into the journal. */
export const STORY_FIELD_NOTES: { id: string; title: string; body: string; milestone: string }[] = [
  {
    id: "FN001", title: "Field note 001 — Prospecting", milestone: "first_float",
    body: "Surface inspection conducted along an exposed sandstone bed in the Hell Creek Formation, Montana. A small fossil fragment was identified on the surface. Recorded as float; original depositional position unknown. Photograph and location recorded.",
  },
  {
    id: "FN002", title: "Field note 002 — Mapping", milestone: "mapped",
    body: "A measured excavation grid was established over the working area. Surface finds and exposed fossil material were assigned positions relative to the grid. Photographic and spatial records retained before further excavation.",
  },
  {
    id: "FN003", title: "Field note 003 — Excavation", milestone: "first_exposed",
    body: "Matrix removed incrementally using hand tools and brushes. Bone surface exposed in situ within channel sandstone. Visible boundaries, fractures, orientation, and surrounding sediment documented. Specimen left supported by surrounding matrix.",
  },
  {
    id: "FN004", title: "Field note 004 — Field collection", milestone: "first_flip",
    body: "Fragile exposed material stabilized with field consolidant where necessary. Specimen perimeter trenched and supporting matrix retained beneath the fossil. Protective separator applied, followed by plaster-and-fabric jacket. Block undercut, turned, and jacket completed on the underside. Field number, orientation, and locality information recorded.",
  },
  {
    id: "FN005", title: "Field note 005 — Laboratory preparation", milestone: "first_prepped",
    body: "Field jacket opened under controlled laboratory conditions. Surrounding matrix removed mechanically using an air scribe where appropriate. Exposed bone inspected and stabilized as required. Original fractures and preparation-related changes documented. Specimen measurements and photographs added to the record.",
  },
  {
    id: "FN006", title: "Field note 006 — Catalog and display", milestone: "first_mounted",
    body: "Prepared specimen entered into the collection catalog and selected for display. Identification, geological provenance, preservation, and preparation history retained with the specimen record. Display represents an incomplete fossil assemblage, not a reconstructed complete skeleton.",
  },
];

/** The published catalog entry, verbatim (per-specimen condition lines are
 *  appended by the journal/museum UI from the specimen's real record). */
export const CATALOG_ENTRY: { heading: string; fields: [string, string][]; description: string } = {
  heading: "Specimen catalog · Published record",
  fields: [
    ["Taxonomic identification", "Tyrannosaurus rex"],
    ["Geological unit", "Hell Creek Formation"],
    ["Geological age", "Late Cretaceous, Maastrichtian"],
    ["Locality", "Montana, USA"],
    ["Depositional context", "Channel sandstone bone bed"],
    ["Material", "Ten recovered bones"],
    ["Preservation", "Incomplete, disarticulated"],
    ["Preparation", "Mechanically prepared"],
    ["Collection history", "Field-mapped, excavated, and jacketed"],
  ],
  description:
    "Partial, disarticulated Tyrannosaurus rex material recovered from a channel sandstone bone bed in the Hell Creek Formation of Montana. The specimen comprises ten recovered bones. Field position and collection context were documented during excavation. The material was protected in a plaster field jacket and subsequently prepared for examination and display.",
};
