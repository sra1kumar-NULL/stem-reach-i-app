import { eq, inArray } from "drizzle-orm";
import { chapters, sections } from "@stemreach/core/db/schema";
import type { SectionDto } from "@stemreach/core";
import type { AppContext } from "./http.js";

/**
 * Student-facing labels (SectionDto) for these topics, with their chapter and
 * subject. The one builder of SectionDto, so every student route (feed,
 * practice day view) sends the same shape.
 */
export async function sectionLabels(db: AppContext["db"], sectionIds: readonly string[]): Promise<SectionDto[]> {
  if (sectionIds.length === 0) return [];
  return db
    .select({
      id: sections.id,
      section_no: sections.sectionNo,
      name: sections.name,
      chapter: chapters.name,
      subject: chapters.subject,
    })
    .from(sections)
    .innerJoin(chapters, eq(sections.chapterId, chapters.id))
    .where(inArray(sections.id, [...sectionIds]));
}
