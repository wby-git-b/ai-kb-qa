/**
 * 评测固定文档（golden fixtures）：内容含独特事实点，
 * 用于检索命中率与回答关键词的可重复评测。
 */
export const FIXTURES: Array<{ filename: string; content: string }> = [
  {
    filename: '报销制度.md',
    content: `# 报销制度

报销单须在每月 25 日前提交，逾期顺延至下月处理。
审批流程为 3 个工作日内完成，金额超过 5000 元需部门总监审批。
差旅住宿标准为每人每天 200 元，伙食补助每人每天 80 元。
打车费需附行程单，发票抬头必须为公司全称。`,
  },
  {
    filename: '入职指南.md',
    content: `# 入职指南

入职当天请携带身份证原件与学历证明复印件。
工位统一安排在 3 楼东区，电脑由设备组当日发放。
新员工实行导师制，导师带教期为 3 个月。
入职培训在每双月第一个周五举行。`,
  },
  {
    filename: '产品手册.md',
    content: `# 产品手册

文档上传支持 txt、md、pdf 三种格式，单个文件不超过 2MB。
上传后系统自动分块并向量化，存入向量数据库供检索。
对话中点击引用角标可跳转到原文并高亮对应段落。`,
  },
  {
    filename: '会议规范.md',
    content: `# 会议规范

部门周会固定在每周一上午 10 点召开。
会议室需提前一天在系统预约，取消请及时释放。
会议纪要需在会后 24 小时内发出，由记录人负责。`,
  },
  {
    filename: '请假制度.md',
    content: `# 请假制度

全职员工年假为 10 天，入职满一年后开始计算。
病假超过 2 天需提供医院证明。
所有请假需在 OA 系统发起申请，事假请提前 1 个工作日申请。`,
  },
  {
    filename: '设备领用.md',
    content: `# 设备领用

办公电脑每 3 年可申请更换一次。
显示器、键盘等外设通过资产管理系统领用。
离职时须归还全部设备，由资产组当面清点。`,
  },
];

export interface EvalCase {
  id: string;
  question: string;
  expectedSource: string;
  /** 真实 LLM 时校验回答是否包含任一关键词 */
  expectedKeywords?: string[];
  /** 验证工具调用的过滤能力 */
  filters?: { filename?: string; dateFrom?: string; dateTo?: string };
}

export const CASES: EvalCase[] = [
  // ---- 报销制度 ----
  { id: 'R01', question: '报销单最晚什么时候提交？', expectedSource: '报销制度.md', expectedKeywords: ['25 日', '25日'] },
  { id: 'R02', question: '差旅住宿的报销标准是每人每天多少？', expectedSource: '报销制度.md', expectedKeywords: ['200'] },
  { id: 'R03', question: '报销金额超过多少需要部门总监审批？', expectedSource: '报销制度.md', expectedKeywords: ['5000'] },
  { id: 'R04', question: '打车费报销需要附什么材料？', expectedSource: '报销制度.md', expectedKeywords: ['行程单'] },
  // ---- 入职指南 ----
  { id: 'O01', question: '入职当天需要携带什么材料？', expectedSource: '入职指南.md', expectedKeywords: ['身份证'] },
  { id: 'O02', question: '新员工导师带教期是多久？', expectedSource: '入职指南.md', expectedKeywords: ['3 个月', '3个月'] },
  { id: 'O03', question: '新员工工位安排在哪里？', expectedSource: '入职指南.md', expectedKeywords: ['3 楼', '3楼'] },
  { id: 'O04', question: '入职培训什么时候举行？', expectedSource: '入职指南.md', expectedKeywords: ['双月', '周五'] },
  // ---- 产品手册 ----
  { id: 'P01', question: '文档上传支持哪些格式？', expectedSource: '产品手册.md', expectedKeywords: ['txt', 'md', 'pdf'] },
  { id: 'P02', question: '上传文件的大小限制是多少？', expectedSource: '产品手册.md', expectedKeywords: ['2MB'] },
  { id: 'P03', question: '点击引用角标会发生什么？', expectedSource: '产品手册.md', expectedKeywords: ['高亮', '跳转'] },
  // ---- 会议规范 ----
  { id: 'M01', question: '部门周会是每周几召开？', expectedSource: '会议规范.md', expectedKeywords: ['周一'] },
  { id: 'M02', question: '会议纪要需要在多长时间内发出？', expectedSource: '会议规范.md', expectedKeywords: ['24 小时', '24小时'] },
  { id: 'M03', question: '会议室需要提前多久预约？', expectedSource: '会议规范.md', expectedKeywords: ['提前一天'] },
  // ---- 请假制度 ----
  { id: 'L01', question: '全职员工年假有几天？', expectedSource: '请假制度.md', expectedKeywords: ['10 天', '10天'] },
  { id: 'L02', question: '病假超过多久需要提供医院证明？', expectedSource: '请假制度.md', expectedKeywords: ['2 天', '2天', '医院'] },
  { id: 'L03', question: '请假申请在哪个系统发起？', expectedSource: '请假制度.md', expectedKeywords: ['OA'] },
  // ---- 设备领用 ----
  { id: 'E01', question: '办公电脑多久可以申请更换一次？', expectedSource: '设备领用.md', expectedKeywords: ['3 年', '3年'] },
  { id: 'E02', question: '显示器键盘等外设通过什么系统领用？', expectedSource: '设备领用.md', expectedKeywords: ['资产'] },
  { id: 'E03', question: '离职时设备怎么处理？', expectedSource: '设备领用.md', expectedKeywords: ['归还'] },
  // ---- 过滤能力（工具调用）----
  { id: 'F01', question: '报销相关的制度有哪些规定？', expectedSource: '报销制度.md', filters: { filename: '报销' } },
  { id: 'F02', question: '入职相关的内容是什么？', expectedSource: '入职指南.md', filters: { filename: '入职' } },
];
