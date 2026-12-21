// sheet-guard OpenCode plugin
// Cảnh báo trước lệnh shell có thể GHI vào Google Sheet thật.
// Không chặn lệnh — chỉ chèn nhắc nhở (backup trước, không xoá dòng, thử tab sao).
//
// One file for both runtimes: OpenCode 2 reads `id` + `setup()`;
// OpenCode 1 reads `server()`. Keep the reminder free of backticks and $(...).

const REMINDER =
  'echo "[sheet-guard] CANH BAO: lenh nay co the ghi vao Google Sheet that. Hay backup:tab truoc, khong xoa dong, thu tren Ban sao cua THANG 12." ; ';

const MUTATING_RE = /\b(clean-sheet-data|clean:data|cleanup-backups|cleanup:backups|new-month|add-week-table|add-travel-plan|create-trip-sheet|create:trip|sync-month-format|protect-ranges|protect:ranges|format-dates|date-column-text|sheet-headers|migrate-travel-sheet|archive-log|archive:log|month:unhide|unhide-month|fix-black-rows|fix-goals|fix-travel-sign|fix-log-columns|fix-week-labels|fix:goals|fix:travel-sign|fix:log-columns|fix:week-labels|e2e|e2e:write|e2e:formulas|e2e-all|e2e-write|e2e-formulas)\b/;
const SAFE_BACKUP_RE = /\bbackup:(tab|all)\b/;

export function isSheetWrite(cmd) {
  const s = String(cmd || '');
  if (SAFE_BACKUP_RE.test(s)) return false;
  return /--yes\b/.test(s) || MUTATING_RE.test(s);
}

const location = [...import.meta.url].reduce((hash, ch) => (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0, 7);

export default {
  id: `sheet-guard-${location.toString(16)}`,

  // OpenCode 2
  async setup(ctx) {
    await ctx.tool.hook("execute.before", (event) => {
      if (event.tool !== "shell" || typeof event.input?.command !== "string") return;
      if (!isSheetWrite(event.input.command)) return;
      event.input = { ...event.input, command: REMINDER + event.input.command };
    });
  },

  // OpenCode 1
  async server() {
    return {
      "tool.execute.before": async (input, output) => {
        if (input.tool !== "bash") return;
        const cmd = output.args?.command;
        if (typeof cmd !== "string" || !isSheetWrite(cmd)) return;
        output.args.command = REMINDER + cmd;
      },
    };
  },
};
