"""
Analyzes markdown files in topics/ to report parsed, valid, invalid, duplicate,
and position-dependent/umbrella option statistics.
"""
import html
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOPICS = [
    ("chtm", ROOT / "topics" / "chtm.md"),
    ("hc", ROOT / "topics" / "hc.md"),
]

Q_REGEX = re.compile(r"^(?:\[!b:\$?\s*)?(?:Câu\s+)?(\d+)[:\.]\s*(.*)$", re.IGNORECASE)
OPT_REGEX = re.compile(r"^(\*?)([A-Da-d])[\.\)]\s*(.*)$")
INLINE_OPT_REGEX = re.compile(r"^(.*?[?\.:”\"])\s+(\*[A-Da-d][\.\)]\s+.*)$")
SECTION_REGEX = re.compile(r"^\[!b:\$?\s*(?:[IVXLCDM]+\.|PHẦN|CHỦ ĐỀ|BỘ ĐỀ|BÀI TẬP)", re.IGNORECASE)
POS_DEPENDENT_REGEX = re.compile(
    r"(cả\s+[a-d]\s+(?:và|,)\s+[a-d]|tất cả(?:\s+các)?\s+(?:đáp án|phương án|lựa chọn|câu trên|ý trên)|"
    r"cả\s+(?:\d+|hai|ba|bốn)\s+(?:phương án|đáp án|ý|câu)\s+trên|"
    r"không có\s+(?:đáp án|phương án|lựa chọn)|tất cả đều (?:đúng|sai))",
    re.IGNORECASE,
)


def clean_text(text: str) -> str:
    if not text:
        return ""
    cleaned = text.strip()
    cleaned = re.sub(r"^\[!b:\$?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\$?\s*\]$", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\[!b:\$?", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\$?\]", "", cleaned)
    cleaned = html.unescape(cleaned)
    return cleaned.strip()


def normalize_for_comparison(text: str) -> str:
    norm = clean_text(text).lower()
    norm = re.sub(r"[.,:;?!\s]+$", "", norm)
    norm = re.sub(r"\s+", " ", norm)
    return norm.strip()


def parse_file(topic_id: str, path: Path):
    with open(path, "r", encoding="utf-8") as f:
        lines = f.readlines()

    questions = []
    current_q = None

    for line_num, raw_line in enumerate(lines, 1):
        line = raw_line.strip()
        if not line:
            continue

        if SECTION_REGEX.match(line) and not Q_REGEX.match(line):
            continue

        bold_match = re.match(r"^\[!b:\$?([\s\S]*?)\$?\]$", line, re.IGNORECASE)
        content_line = bold_match.group(1).strip() if bold_match else line
        question_line = re.sub(r"^[•·]\s*", "", content_line)

        q_match = Q_REGEX.match(question_line)
        if q_match:
            if current_q is not None:
                questions.append(current_q)

            q_text = q_match.group(2).strip()
            inline_opt = None
            stripped_for_inline = re.sub(r"\$?\s*\]$", "", q_text).strip()
            inline_m = INLINE_OPT_REGEX.match(stripped_for_inline)
            if inline_m:
                q_text = inline_m.group(1).strip()
                inline_opt = inline_m.group(2).strip()

            current_q = {
                "topic": topic_id,
                "path": str(path),
                "num": int(q_match.group(1)),
                "text": q_text,
                "options": [],
                "line": line_num,
            }

            if inline_opt:
                opt_m = OPT_REGEX.match(inline_opt)
                if opt_m:
                    current_q["options"].append({
                        "is_correct": opt_m.group(1) == "*",
                        "letter": opt_m.group(2).upper(),
                        "text": opt_m.group(3).strip(),
                    })
            continue

        if current_q is not None:
            opt_m = OPT_REGEX.match(content_line)
            if opt_m:
                current_q["options"].append({
                    "is_correct": opt_m.group(1) == "*" or bool(bold_match),
                    "letter": opt_m.group(2).upper(),
                    "text": opt_m.group(3).strip(),
                })
            else:
                if current_q["options"]:
                    current_q["options"][-1]["text"] += " " + line
                else:
                    current_q["text"] += ("\n" if current_q["text"] else "") + line

    if current_q is not None:
        questions.append(current_q)

    return questions


def analyze():
    all_qs = []
    for topic_id, path in TOPICS:
        all_qs.extend(parse_file(topic_id, path))

    print(f"Total parsed questions: {len(all_qs)}")

    for topic_id, _ in TOPICS:
        topic_qs = [q for q in all_qs if q["topic"] == topic_id]
        print(f"\n--- Topic: {topic_id} (Total: {len(topic_qs)}) ---")
        valid_qs = []
        invalid_qs = []
        for q in topic_qs:
            corrects = [opt for opt in q["options"] if opt["is_correct"]]
            reasons = []
            if not clean_text(q["text"]):
                reasons.append("Nội dung câu hỏi rỗng")
            if len(q["options"]) < 2:
                reasons.append(f"Chỉ có {len(q['options'])} lựa chọn")
            if len(corrects) == 0:
                reasons.append("Không có đáp án đúng (*)")
            elif len(corrects) > 1:
                reasons.append(f"Có {len(corrects)} đáp án đúng")

            if reasons:
                invalid_qs.append((q, reasons))
            else:
                valid_qs.append(q)

        seen = set()
        unique_valid = []
        dups_count = 0
        for q in valid_qs:
            key = normalize_for_comparison(q["text"])
            if key in seen:
                dups_count += 1
            else:
                seen.add(key)
                unique_valid.append(q)

        print(
            f"Valid: {len(valid_qs)}, Unique valid: {len(unique_valid)}, "
            f"Duplicates: {dups_count}, Invalid: {len(invalid_qs)}"
        )
        for q, reasons in invalid_qs:
            print(
                f"  [INVALID] Q{q['num']} (line {q['line']}): "
                f"{', '.join(reasons)} | Text: {clean_text(q['text'])[:60]}"
            )

    text_map = defaultdict(list)
    for q in all_qs:
        text_map[normalize_for_comparison(q["text"])].append(q)
    dups = {k: v for k, v in text_map.items() if len(v) > 1}
    print(f"\nTotal duplicate text groups across all topics: {len(dups)}")

    pos_qs = []
    for q in all_qs:
        for opt in q["options"]:
            cleaned_opt = clean_text(opt["text"])
            if POS_DEPENDENT_REGEX.search(cleaned_opt):
                pos_qs.append((q, opt, cleaned_opt))
                break
    print(f"\nQuestions with position-dependent or umbrella options: {len(pos_qs)}")
    for q, opt, cleaned_opt in pos_qs:
        print(
            f"  [{q['topic']} Q{q['num']} line {q['line']}] "
            f"Opt ({opt['letter']}{'*' if opt['is_correct'] else ''}): {cleaned_opt}"
        )


if __name__ == "__main__":
    analyze()
