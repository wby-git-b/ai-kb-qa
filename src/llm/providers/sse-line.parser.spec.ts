import { parseOpenAiSseLine } from './sse-line.parser';

describe('parseOpenAiSseLine', () => {
  it('解析增量 token', () => {
    const line = 'data: {"choices":[{"delta":{"content":"你"}}]}';
    expect(parseOpenAiSseLine(line)).toEqual({ type: 'token', text: '你' });
  });

  it('识别 [DONE] 结束标记', () => {
    expect(parseOpenAiSseLine('data: [DONE]')).toEqual({ type: 'done' });
  });

  it('忽略空行、非 data 行、坏 JSON、空 delta', () => {
    expect(parseOpenAiSseLine('')).toBeNull();
    expect(parseOpenAiSseLine('event: ping')).toBeNull();
    expect(parseOpenAiSseLine('data: {broken')).toBeNull();
    expect(parseOpenAiSseLine('data: {"choices":[{"delta":{"role":"assistant"}}]}')).toBeNull();
    expect(parseOpenAiSseLine('data: {"choices":[{"delta":{"content":""}}]}')).toBeNull();
    expect(parseOpenAiSseLine('data: {"choices":[]}')).toBeNull();
  });

  it('容忍 data: 后带空格', () => {
    expect(parseOpenAiSseLine('data:   {"choices":[{"delta":{"content":"hi"}}]}')).toEqual({
      type: 'token',
      text: 'hi',
    });
  });
});
