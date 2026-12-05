import { describe, expect, it } from "vitest";
import { lessonReadiness } from "@/features/curriculum/quality";

describe("lessonReadiness (admin lessons list and content quality)", () => {
  it("blocks a lesson with no published exercise", () => {
    expect(lessonReadiness({ publishedExerciseTypes: [], newCharacters: 0 }).level).toBe("blocked");
    expect(lessonReadiness({ publishedExerciseTypes: [], newCharacters: 3 }).level).toBe("blocked");
  });

  it("warns when new characters have no free-writing exercise", () => {
    const r = lessonReadiness({
      publishedExerciseTypes: ["STROKE_TRACE", "MULTIPLE_CHOICE"],
      newCharacters: 2,
    });
    expect(r.level).toBe("warning");
  });

  it("is ready with free writing, or with no new characters at all", () => {
    expect(
      lessonReadiness({ publishedExerciseTypes: ["FREEHAND_WRITING"], newCharacters: 2 }).level,
    ).toBe("ready");
    expect(
      lessonReadiness({ publishedExerciseTypes: ["MULTIPLE_CHOICE"], newCharacters: 0 }).level,
    ).toBe("ready");
  });
});
