import { Hono } from "hono";
import { and, count, eq, sql } from "drizzle-orm";
import { chapters, sections, questions } from "@stemreach/core/db/schema";
import { requireRole } from "../lib/auth.js";
import { isDefaultBank } from "../lib/reviews.js";
import type { AppContext } from "../lib/http.js";
import type { SyllabusResponse } from "@stemreach/core";

export function routes(ctx: AppContext): Hono {
  const app = new Hono();

  // GET /api/syllabus — chapters → sections tree with question counts (teacher)
  app.get("/", requireRole("teacher"), async (c) => {
    const rows = await ctx.db
      .select({
        chapterId: chapters.id,
        ncertNo: chapters.ncertNo,
        chapterName: chapters.name,
        subject: chapters.subject,
        sectionId: sections.id,
        sectionNo: sections.sectionNo,
        sectionName: sections.name,
        sectionSortOrder: sections.sortOrder,
        sectionIncludeDefault: sections.includeDefault,
        questionCount: count(questions.id),
        // Questions students can actually receive: enabled AND published (drafts and archived excluded),
        // and STEMRI questions only where the topic's switch allows them.
        enabledCount: count(
          sql`case when ${questions.enabled} and ${questions.status} = 'published' and (not ${isDefaultBank()} or ${sections.includeDefault}) then 1 end`,
        ),
        // STEMRI questions students could receive if the switch is on (ignores the switch).
        defaultCount: count(sql`case when ${questions.enabled} and ${questions.status} = 'published' and ${isDefaultBank()} then 1 end`),
      })
      .from(chapters)
      .leftJoin(sections, eq(sections.chapterId, chapters.id))
      .leftJoin(questions, eq(questions.sectionId, sections.id))
      .groupBy(chapters.id, sections.id)
      .orderBy(chapters.ncertNo, sections.sortOrder);

    const byChapter = new Map<string, SyllabusResponse["chapters"][number]>();
    for (const r of rows) {
      // Chapters with no topics yet are listed too (sections: []): a teacher who just created one
      // needs to see it to add its first topic or delete it.
      const chapter = byChapter.get(r.chapterId) ?? {
        id: r.chapterId,
        ncert_no: r.ncertNo,
        name: r.chapterName,
        subject: r.subject,
        sections: [],
      };
      byChapter.set(r.chapterId, chapter);
      if (!r.sectionId || !r.sectionNo || !r.sectionName) continue;
      chapter.sections.push({
        id: r.sectionId,
        section_no: r.sectionNo,
        name: r.sectionName,
        question_count: r.questionCount,
        enabled_question_count: Number(r.enabledCount ?? 0),
        sort_order: r.sectionSortOrder ?? undefined,
        include_default: r.sectionIncludeDefault ?? true,
        default_question_count: Number(r.defaultCount ?? 0),
      });
    }

    const body: SyllabusResponse = { chapters: [...byChapter.values()] };
    return c.json(body);
  });

  return app;
}
