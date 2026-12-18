// 运营内容的唯一默认源。value 是持久化业务值，后台只修改 label，不改历史数据语义。
const options = (labels) => labels.map((label, i) => ({ value: i + 1, label }))
const words = (labels) => labels.map((label) => ({ value: label, label }))
const defaults = {
  brandName: '核电海工',
  searchPlaceholder: '搜索工种、地区、薪资',
  safetyNotice: '凡要求缴纳押金、保证金的招工信息，请谨慎核实并举报。',
  platformNotice: '平台只提供信息展示服务，信息真实性需自己核实确认。',
  badges: { urgent: '急招', top: '置顶', verified: '企业认证' },
  tabs: ['首页', '发布招工', '我的'],
  shortcuts: [],
  dictionaries: {
    salaryUnits: options(['元/天', '元/小时', '元/月', '面议']),
    payTypes: options(['压一付一', '月结', '完工结算', '公司直发', '面议']),
    accommodation: options(['包吃住', '仅包住', '不包', '面议', '仅包吃']),
    travel: options(['报销往返', '报销单程', '不报销', '面议']),
    medicalExamCosts: [
      { value: 'employer', label: '招工方承担' },
      { value: 'worker', label: '个人承担' },
      { value: 'not_needed', label: '无需体检' },
      { value: 'negotiable', label: '面议' }
    ],
    durationUnits: [
      { value: 'day', label: '天' }, { value: 'month', label: '个月' },
      { value: 'long_term', label: '长期' }, { value: 'undetermined', label: '待定' }
    ],
    jobExperience: [
      { value: 'any', label: '不限' }, { value: 'lt1', label: '1年以内' },
      { value: '1to3', label: '1–3年' }, { value: '3to5', label: '3–5年' },
      { value: '5to8', label: '5–8年' }, { value: 'gte8', label: '8年以上' }
    ],
    criminalRecordRequirements: [
      { value: 'not_required', label: '不要求' }, { value: 'required', label: '需要提供' }
    ],
    certificates: words(['双证', '单证', '无证', '有证成手', '不限']),
    companyScales: words(['50人以下', '50-200人', '200-500人', '500-1000人', '1000人以上']),
    // 1–5 保留历史语义，6 专用于历史黑名单申诉，不用于帖子举报。
    reportTypes: [
      { value: 1, label: '虚假信息' },
      { value: 7, label: '薪资待遇不符' },
      { value: 8, label: '工作内容/地点不符' },
      { value: 9, label: '收费/押金/培训贷款' },
      { value: 10, label: '拖欠工资' },
      { value: 11, label: '已招满/停止招聘' },
      { value: 4, label: '骚扰/诈骗' },
      { value: 2, label: '重复信息' },
      { value: 3, label: '违法信息' },
      { value: 5, label: '其他' }
    ],
    experience: words(['1 年以内', '1-3 年', '3-5 年', '5-8 年', '8 年以上']),
    availability: words(['随时到岗', '一周内', '半个月后', '面议']),
    salaryRanges: [
      { value: 'all', label: '薪资不限', min: 0, max: 0 },
      { value: '200', label: '200–300元/天', min: 200, max: 300 },
      { value: '300', label: '300–500元/天', min: 300, max: 500 },
      { value: '500', label: '500元/天以上', min: 500, max: 0 }
    ],
    timeRanges: [
      { value: 0, label: '时间不限' },
      { value: 24, label: '今天' },
      { value: 72, label: '近三天' },
      { value: 168, label: '近一周' }
    ]
  },
  services: [
    {
      value: 'enterprise',
      label: '企业认证',
      icon: 'staff',
      tone: 'blue',
      path: '/pages/employer/certification',
      enabled: true
    },
    {
      value: 'messages',
      label: '消息通知',
      icon: 'notification-filled',
      tone: 'orange',
      path: '/pages/message/index',
      enabled: true
    },
    {
      value: 'applications',
      label: '我的报名',
      icon: 'paperplane',
      tone: 'blue',
      path: '/pages/mine/myApplications',
      enabled: true
    },
  ],
  faqs: []
}
const fixedDictionaries = ['salaryUnits', 'payTypes', 'accommodation', 'travel', 'reportTypes',
  'medicalExamCosts', 'durationUnits', 'jobExperience', 'criminalRecordRequirements']
// 这两组 value 决定金额与工期计算，允许隐藏/恢复，不能创建新的计算单位。
const systemDictionaries = ['salaryUnits', 'durationUnits']
const numericDictionaries = ['salaryUnits', 'payTypes', 'accommodation', 'travel', 'reportTypes', 'timeRanges']
module.exports = { defaults, fixedDictionaries, systemDictionaries, numericDictionaries }
