import { formatSseEvent } from './sse.util';

describe('formatSseEvent', () => {
  it('标准帧格式：event 行 + 单行 data + 空行', () => {
    const frame = formatSseEvent('token', { delta: '你好' });
    expect(frame).toBe('event: token\ndata: {"delta":"你好"}\n\n');
  });

  it('data 内的换行被 JSON 转义，保持单行', () => {
    const frame = formatSseEvent('error', { message: 'line1\nline2' });
    const dataLine = frame.split('\n')[1];
    expect(dataLine).toBe('data: {"message":"line1\\nline2"}');
  });
});
