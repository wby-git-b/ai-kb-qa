/**
 * SSE 帧格式化（纯函数）：data 行必须是单行 JSON，JSON.stringify 自动转义换行。
 * 输出格式：
 *   event: <name>\n
 *   data: <json>\n
 *   \n
 */
export function formatSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}
