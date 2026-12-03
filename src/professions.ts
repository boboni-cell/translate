export type GlossaryGroup = {
  name: string;
  terms: string[];
};

export type ProfessionPreset = {
  id: string;
  name: string;
  groups: GlossaryGroup[];
};

function terms(rows: string[]) {
  return rows.flatMap((row) => row.split("|").map((term) => term.trim())).filter(Boolean);
}

const commonGroups: GlossaryGroup[] = [
  {
    name: "通用沟通",
    terms: terms([
      "会议 | meeting | 회의 | 会議",
      "项目 | project | 프로젝트 | プロジェクト",
      "客户 | client | 고객 | クライアント",
      "负责人 | owner | 담당자 | 担当者",
      "需求 | requirement | 요구사항 | 要件",
      "反馈 | feedback | 피드백 | フィードバック",
      "修改 | revision | 수정 | 修正",
      "确认 | confirmation | 확인 | 確認",
      "交付物 | deliverable | 산출물 | 成果物",
      "截止日期 | deadline | 마감일 | 締め切り",
      "里程碑 | milestone | 마일스톤 | マイルストーン",
      "优先级 | priority | 우선순위 | 優先順位",
      "风险 | risk | 리스크 | リスク",
      "下一步 | next step | 다음 단계 | 次のステップ",
      "行动项 | action item | 액션 아이템 | アクションアイテム",
      "质量 | quality | 품질 | 品質",
      "启动会 | kickoff | 킥오프 | キックオフ",
      "交接 | handoff | 인수인계 | 引き継ぎ",
      "草稿 | draft | 초안 | 草案",
      "最终版 | final version | 최종 버전 | 最終版",
      "工作范围 | scope | 업무 범위 | 作業範囲",
      "预算 | budget | 예산 | 予算",
      "资源 | resource | 리소스 | リソース",
      "工作安排 | schedule | 일정 | スケジュール",
      "汇报 | report | 보고 | 報告",
      "评审 | review | 리뷰 | レビュー",
      "结论 | conclusion | 결론 | 結論",
      "证据 | evidence | 근거 | 根拠",
      "问题与回答 | Q&A | 질의응답 | 質疑応答",
    ]),
  },
];

const visualGroups: GlossaryGroup[] = [
  {
    name: "视觉概念",
    terms: terms([
      "视觉传达 | visual communication | 시각디자인 | ビジュアルデザイン",
      "平面设计 | graphic design | 그래픽디자인 | グラフィックデザイン",
      "品牌识别 | brand identity | 브랜드 아이덴티티 | ブランドアイデンティティ",
      "品牌策略 | brand strategy | 브랜드 전략 | ブランド戦略",
      "视觉识别系统 | visual identity system | 비주얼 아이덴티티 시스템 | ビジュアルアイデンティティシステム",
      "创意概念 | creative concept | 크리에이티브 콘셉트 | クリエイティブコンセプト",
      "设计概念 | design concept | 디자인 콘셉트 | デザインコンセプト",
      "艺术指导 | art direction | 아트 디렉션 | アートディレクション",
      "创意指导 | creative direction | 크리에이티브 디렉션 | クリエイティブディレクション",
      "情绪板 | moodboard | 무드보드 | ムードボード",
      "视觉调研 | visual research | 비주얼 리서치 | ビジュアルリサーチ",
      "设计策略 | design strategy | 디자인 전략 | デザイン戦略",
      "品牌语言 | brand language | 브랜드 언어 | ブランド言語",
      "视觉语言 | visual language | 시각 언어 | ビジュアル言語",
      "设计理念 | design rationale | 디자인 근거 | デザイン根拠",
      "目标受众 | target audience | 타깃 오디언스 | ターゲットオーディエンス",
    ]),
  },
  {
    name: "字体排印",
    terms: terms([
      "字体设计 | typography | 타이포그래피 | タイポグラフィ",
      "字体 | typeface | 서체 | 書体",
      "字族 | font family | 폰트 패밀리 | フォントファミリー",
      "衬线体 | serif | 세리프체 | セリフ体",
      "无衬线体 | sans-serif | 산세리프체 | サンセリフ体",
      "展示字体 | display type | 디스플레이 서체 | ディスプレイ書体",
      "正文 | body text | 본문 | 本文",
      "标题字 | headline | 헤드라인 | 見出し",
      "字重 | font weight | 폰트 굵기 | フォントウェイト",
      "字号 | font size | 폰트 크기 | フォントサイズ",
      "行距 | leading | 행간 | 行送り",
      "字距 | letter spacing | 자간 | 字間",
      "字偶距 | kerning | 커닝 | カーニング",
      "字形 | glyph | 글리프 | グリフ",
      "可变字体 | variable font | 가변 폰트 | バリアブルフォント",
      "文字层级 | typographic hierarchy | 타이포 계층 | 文字の階層",
    ]),
  },
  {
    name: "版式与印刷",
    terms: terms([
      "版式设计 | layout design | 레이아웃 디자인 | レイアウトデザイン",
      "网格 | grid | 그리드 | グリッド",
      "栅格系统 | grid system | 그리드 시스템 | グリッドシステム",
      "分栏 | column | 컬럼 | 段組",
      "页边距 | margin | 여백 | マージン",
      "栏间距 | gutter | 거터 | 段間",
      "留白 | white space | 여백 | 余白",
      "对齐 | alignment | 정렬 | 整列",
      "对比 | contrast | 대비 | コントラスト",
      "邻近 | proximity | 근접 | 近接",
      "构图 | composition | 구도 | 構図",
      "裁切 | crop | 크롭 | トリミング",
      "出血 | bleed | 도련 | 塗り足し",
      "安全区 | safe area | 안전 영역 | セーフエリア",
      "折页 | fold | 접지 | 折り",
      "跨页 | spread | 펼침면 | 見開き",
      "母版 | master page | 마스터 페이지 | マスターページ",
      "印刷就绪 | print-ready | 인쇄 준비 | 印刷用データ",
    ]),
  },
  {
    name: "色彩与图像",
    terms: terms([
      "色彩系统 | color system | 컬러 시스템 | カラーシステム",
      "色板 | color palette | 컬러 팔레트 | カラーパレット",
      "主色 | primary color | 주 색상 | メインカラー",
      "辅助色 | secondary color | 보조 색상 | サブカラー",
      "强调色 | accent color | 강조 색상 | アクセントカラー",
      "色相 | hue | 색상 | 色相",
      "饱和度 | saturation | 채도 | 彩度",
      "明度 | brightness | 명도 | 明度",
      "色温 | color temperature | 색온도 | 色温度",
      "色彩对比 | color contrast | 색상 대비 | 色のコントラスト",
      "色彩可访问性 | color accessibility | 색각 접근성 | 色覚アクセシビリティ",
      "印刷色 | CMYK | CMYK | CMYK",
      "屏幕色 | RGB | RGB | RGB",
      "专色 | Pantone | 팬톤 | パントン",
      "分辨率 | resolution | 해상도 | 解像度",
      "透明背景 | transparent background | 투명 배경 | 透明背景",
      "图像压缩 | image compression | 이미지 압축 | 画像圧縮",
    ]),
  },
  {
    name: "品牌与包装",
    terms: terms([
      "标志设计 | logo design | 로고 디자인 | ロゴデザイン",
      "品牌标志 | logo | 로고 | ロゴ",
      "图形标志 | symbol | 심볼 | シンボル",
      "文字标志 | wordmark | 워드마크 | ワードマーク",
      "组合标志 | lockup | 조합형 로고 | ロックアップ",
      "字母标志 | monogram | 모노그램 | モノグラム",
      "标志网格 | logo grid | 로고 그리드 | ロゴグリッド",
      "留空范围 | clear space | 보호 여백 | クリアスペース",
      "最小尺寸 | minimum size | 최소 크기 | 最小サイズ",
      "品牌指南 | brand guideline | 브랜드 가이드라인 | ブランドガイドライン",
      "品牌规范 | brand manual | 브랜드 매뉴얼 | ブランドマニュアル",
      "商标 | trademark | 상표 | 商標",
      "品牌口号 | tagline | 태그라인 | タグライン",
      "包装设计 | packaging design | 패키지 디자인 | パッケージデザイン",
      "刀版图 | dieline | 도면 | ダイライン",
      "条形码 | barcode | 바코드 | バーコード",
      "开箱体验 | unboxing experience | 언박싱 경험 | 開封体験",
      "表面工艺 | finish | 후가공 | 表面加工",
    ]),
  },
  {
    name: "数字与展示",
    terms: terms([
      "主视觉 | key visual | 키 비주얼 | キービジュアル",
      "社交媒体 | social media | 소셜 미디어 | ソーシャルメディア",
      "横幅 | banner | 배너 | バナー",
      "缩略图 | thumbnail | 썸네일 | サムネイル",
      "轮播图 | carousel | 캐러셀 | カルーセル",
      "落地页 | landing page | 랜딩 페이지 | ランディングページ",
      "响应式 | responsive | 반응형 | レスポンシブ",
      "画面比例 | aspect ratio | 화면 비율 | アスペクト比",
      "安全区域 | safe zone | 세이프 존 | セーフゾーン",
      "动效 | motion design | 모션 디자인 | モーションデザイン",
      "分镜 | storyboard | 스토리보드 | 絵コンテ",
      "矢量文件 | SVG | SVG | SVG",
      "展示设计 | exhibition design | 전시 디자인 | 展示デザイン",
      "展位 | booth | 부스 | ブース",
      "导视系统 | wayfinding | 사인 시스템 | サイン計画",
      "环境图形 | environmental graphics | 환경 그래픽 | 環境グラフィック",
      "标识牌 | signage | 사인물 | サイン",
      "效果图 | mockup | 목업 | モックアップ",
    ]),
  },
  {
    name: "设计流程",
    terms: terms([
      "设计简报 | design brief | 디자인 브리프 | デザインブリーフ",
      "客户提案 | client presentation | 고객 제안 | クライアント提案",
      "方案提案 | proposal | 제안서 | 提案書",
      "比稿 | pitch | 피치 | プレゼン",
      "概念开发 | concept development | 콘셉트 개발 | コンセプト開発",
      "草图 | sketch | 스케치 | スケッチ",
      "线框图 | wireframe | 와이어프레임 | ワイヤーフレーム",
      "原型 | prototype | 프로토타입 | プロトタイプ",
      "视觉样稿 | visual mockup | 시안 | ビジュアル案",
      "印前检查 | prepress check | 인쇄 전 점검 | プリプレスチェック",
      "印刷打样 | print proof | 인쇄 교정 | 印刷校正",
      "供应商 | vendor | 공급업체 | サプライヤー",
      "最终交付 | final delivery | 최종 전달 | 最終納品",
    ]),
  },
  {
    name: "作品集与答辩",
    terms: terms([
      "作品集 | portfolio | 포트폴리오 | ポートフォリオ",
      "案例研究 | case study | 케이스 스터디 | ケーススタディ",
      "毕业设计 | graduation project | 졸업 작품 | 卒業制作",
      "论文答辩 | thesis defense | 논문 발표 | 論文発表",
      "设计说明 | design statement | 디자인 설명 | デザイン説明",
      "研究问题 | research question | 연구 질문 | 研究課題",
      "研究方法 | methodology | 연구 방법 | 研究方法",
      "评委提问 | committee question | 심사위원 질문 | 審査員の質問",
      "设计贡献 | design contribution | 디자인 기여 | デザイン貢献",
      "研究局限 | limitation | 연구 한계 | 研究の限界",
    ]),
  },
];

const productGroups: GlossaryGroup[] = [
  {
    name: "产品规划",
    terms: terms([
      "产品经理 | product manager | 프로덕트 매니저 | プロダクトマネージャー",
      "产品需求文档 | PRD | 제품 요구사항 문서 | 製品要件定義書",
      "最小可行产品 | MVP | 최소 기능 제품 | 実用最小限の製品",
      "路线图 | roadmap | 로드맵 | ロードマップ",
      "用户故事 | user story | 사용자 스토리 | ユーザーストーリー",
      "验收标准 | acceptance criteria | 인수 기준 | 受け入れ基準",
      "用户旅程 | user journey | 사용자 여정 | ユーザージャーニー",
      "价值主张 | value proposition | 가치 제안 | 価値提案",
    ]),
  },
  {
    name: "产品分析",
    terms: terms([
      "关键绩效指标 | KPI | 핵심 성과 지표 | 重要業績評価指標",
      "目标与关键结果 | OKR | 목표와 핵심 결과 | 目標と主要な結果",
      "用户研究 | user research | 사용자 조사 | ユーザーリサーチ",
      "可用性测试 | usability test | 사용성 테스트 | ユーザビリティテスト",
      "转化率 | conversion rate | 전환율 | コンバージョン率",
      "留存率 | retention rate | 재방문율 | 継続率",
      "A/B 测试 | A/B test | A/B 테스트 | A/Bテスト",
      "灰度发布 | canary release | 카나리 배포 | カナリアリリース",
    ]),
  },
  {
    name: "AI 产品",
    terms: terms([
      "检索增强生成 | RAG | 검색 증강 생성 | 検索拡張生成",
      "大语言模型 | LLM | 대규모 언어 모델 | 大規模言語モデル",
      "提示词 | prompt | 프롬프트 | プロンプト",
      "幻觉 | hallucination | 할루시네이션 | ハルシネーション",
      "上下文窗口 | context window | 컨텍스트 윈도우 | コンテキストウィンドウ",
      "模型评估 | model evaluation | 모델 평가 | モデル評価",
      "人工审核 | human review | 사람 검토 | 人による確認",
      "隐私与合规 | privacy and compliance | 개인정보와 규정 준수 | プライバシーとコンプライアンス",
    ]),
  },
];

const softwareGroups: GlossaryGroup[] = [
  {
    name: "软件工程",
    terms: terms([
      "前端 | frontend | 프런트엔드 | フロントエンド",
      "后端 | backend | 백엔드 | バックエンド",
      "接口 | API | API | API",
      "软件开发工具包 | SDK | SDK | SDK",
      "数据库 | database | 데이터베이스 | データベース",
      "部署 | deployment | 배포 | デプロイ",
      "代码仓库 | repository | 저장소 | リポジトリ",
      "拉取请求 | pull request | 풀 리퀘스트 | プルリクエスト",
      "代码评审 | code review | 코드 리뷰 | コードレビュー",
      "版本控制 | version control | 버전 관리 | バージョン管理",
    ]),
  },
  {
    name: "质量与运维",
    terms: terms([
      "自动化测试 | automated test | 자동화 테스트 | 自動テスト",
      "单元测试 | unit test | 단위 테스트 | ユニットテスト",
      "集成测试 | integration test | 통합 테스트 | 統合テスト",
      "持续集成 | CI | 지속적 통합 | 継続的インテグレーション",
      "持续交付 | CD | 지속적 전달 | 継続的デリバリー",
      "延迟 | latency | 지연 시간 | レイテンシ",
      "吞吐量 | throughput | 처리량 | スループット",
      "故障 | incident | 장애 | インシデント",
      "回滚 | rollback | 롤백 | ロールバック",
      "监控 | monitoring | 모니터링 | モニタリング",
    ]),
  },
  {
    name: "AI 工程",
    terms: terms([
      "嵌入向量 | embedding | 임베딩 | 埋め込み",
      "微调 | fine-tuning | 파인튜닝 | ファインチューニング",
      "推理 | inference | 추론 | 推論",
      "令牌 | token | 토큰 | トークン",
      "向量数据库 | vector database | 벡터 데이터베이스 | ベクトルデータベース",
      "模型上下文协议 | MCP | 모델 컨텍스트 프로토콜 | モデルコンテキストプロトコル",
      "多模态 | multimodal | 멀티모달 | マルチモーダル",
      "视觉语言模型 | vision-language model | 비전 언어 모델 | 視覚言語モデル",
      "智能体 | agent | 에이전트 | エージェント",
      "对齐 | alignment | 정렬 | アラインメント",
    ]),
  },
];

const uxGroups: GlossaryGroup[] = [
  {
    name: "交互与体验",
    terms: terms([
      "用户体验 | user experience | 사용자 경험 | ユーザー体験",
      "用户界面 | user interface | 사용자 인터페이스 | ユーザーインターフェース",
      "交互设计 | interaction design | 인터랙션 디자인 | インタラクションデザイン",
      "信息架构 | information architecture | 정보 구조 | 情報アーキテクチャ",
      "导航 | navigation | 내비게이션 | ナビゲーション",
      "可用性 | usability | 사용성 | ユーザビリティ",
      "可访问性 | accessibility | 접근성 | アクセシビリティ",
      "任务流程 | task flow | 작업 흐름 | タスクフロー",
      "界面状态 | UI state | UI 상태 | UI状態",
      "错误状态 | error state | 오류 상태 | エラー状態",
    ]),
  },
  {
    name: "设计交付",
    terms: terms([
      "线框图 | wireframe | 와이어프레임 | ワイヤーフレーム",
      "原型 | prototype | 프로토타입 | プロトタイプ",
      "组件 | component | 컴포넌트 | コンポーネント",
      "设计令牌 | design token | 디자인 토큰 | デザイントークン",
      "响应式 | responsive | 반응형 | レスポンシブ",
      "用户测试 | user testing | 사용자 테스트 | ユーザーテスト",
      "设计标注 | design specification | 디자인 명세 | デザイン仕様",
      "开发交接 | developer handoff | 개발 인계 | 開発引き継ぎ",
    ]),
  },
];

const mediaGroups: GlossaryGroup[] = [
  {
    name: "三维与视频",
    terms: terms([
      "三维建模 | 3D modeling | 3D 모델링 | 3Dモデリング",
      "渲染 | rendering | 렌더링 | レンダリング",
      "材质 | material | 재질 | マテリアル",
      "纹理 | texture | 텍스처 | テクスチャ",
      "灯光 | lighting | 조명 | ライティング",
      "关键帧 | keyframe | 키프레임 | キーフレーム",
      "时间轴 | timeline | 타임라인 | タイムライン",
      "分镜 | storyboard | 스토리보드 | 絵コンテ",
      "剪辑 | editing | 편집 | 編集",
    ]),
  },
  {
    name: "成片与交付",
    terms: terms([
      "帧率 | frame rate | 프레임 레이트 | フレームレート",
      "分辨率 | resolution | 해상도 | 解像度",
      "编码 | codec | 코덱 | コーデック",
      "合成 | compositing | 합성 | コンポジット",
      "循环播放 | loop | 반복 재생 | ループ再生",
      "转场 | transition | 전환 효과 | トランジション",
      "字幕 | subtitle | 자막 | 字幕",
      "母版 | master file | 마스터 파일 | マスターファイル",
    ]),
  },
];

const marketingGroups: GlossaryGroup[] = [
  {
    name: "市场与品牌",
    terms: terms([
      "市场营销 | marketing | 마케팅 | マーケティング",
      "品牌定位 | brand positioning | 브랜드 포지셔닝 | ブランドポジショニング",
      "营销活动 | campaign | 캠페인 | キャンペーン",
      "目标受众 | target audience | 타깃 오디언스 | ターゲットオーディエンス",
      "消费者洞察 | consumer insight | 소비자 인사이트 | 消費者インサイト",
      "市场细分 | segmentation | 시장 세분화 | 市場細分化",
      "竞品分析 | competitor analysis | 경쟁사 분석 | 競合分析",
      "品牌认知 | brand awareness | 브랜드 인지도 | ブランド認知",
    ]),
  },
  {
    name: "传播与转化",
    terms: terms([
      "转化率 | conversion rate | 전환율 | コンバージョン率",
      "点击率 | CTR | 클릭률 | クリック率",
      "获客成本 | CAC | 고객 획득 비용 | 顧客獲得コスト",
      "广告支出回报率 | ROAS | 광고 지출 수익률 | 広告費用対効果",
      "销售漏斗 | sales funnel | 판매 퍼널 | セールスファネル",
      "搜索引擎优化 | SEO | 검색 엔진 최적화 | 検索エンジン最適化",
      "内容营销 | content marketing | 콘텐츠 마케팅 | コンテンツマーケティング",
      "用户增长 | growth | 사용자 성장 | グロース",
    ]),
  },
];

const financeGroups: GlossaryGroup[] = [
  {
    name: "财务分析",
    terms: terms([
      "收入 | revenue | 매출 | 売上高",
      "毛利 | gross profit | 매출총이익 | 売上総利益",
      "毛利率 | gross margin | 매출총이익률 | 売上総利益率",
      "营业利润 | operating profit | 영업이익 | 営業利益",
      "现金流 | cash flow | 현금 흐름 | キャッシュフロー",
      "资产负债表 | balance sheet | 재무상태표 | 貸借対照表",
      "利润表 | income statement | 손익계산서 | 損益計算書",
      "投资回报率 | ROI | 투자 수익률 | 投資収益率",
      "估值 | valuation | 기업 가치 평가 | バリュエーション",
      "审计 | audit | 감사 | 監査",
    ]),
  },
  {
    name: "投资与合规",
    terms: terms([
      "投资组合 | portfolio | 투자 포트폴리오 | ポートフォリオ",
      "风险敞口 | risk exposure | 리스크 노출 | リスクエクスポージャー",
      "尽职调查 | due diligence | 실사 | デューデリジェンス",
      "合规 | compliance | 규정 준수 | コンプライアンス",
      "内部控制 | internal control | 내부 통제 | 内部統制",
      "财务预测 | financial forecast | 재무 예측 | 財務予測",
      "资本支出 | capital expenditure | 자본 지출 | 設備投資",
      "流动性 | liquidity | 유동성 | 流動性",
    ]),
  },
];

const legalGroups: GlossaryGroup[] = [
  {
    name: "合同与责任",
    terms: terms([
      "合同 | contract | 계약 | 契約",
      "条款 | clause | 조항 | 条項",
      "责任 | liability | 책임 | 責任",
      "赔偿 | indemnity | 배상 | 補償",
      "违约 | breach of contract | 계약 위반 | 契約違反",
      "管辖 | jurisdiction | 관할권 | 管轄",
      "知识产权 | intellectual property | 지식재산권 | 知的財産権",
      "保密协议 | NDA | 비밀유지계약 | 秘密保持契約",
      "终止 | termination | 계약 해지 | 契約終了",
      "争议解决 | dispute resolution | 분쟁 해결 | 紛争解決",
    ]),
  },
  {
    name: "合规与审查",
    terms: terms([
      "法律意见 | legal opinion | 법률 의견 | 法的意見",
      "监管要求 | regulatory requirement | 규제 요건 | 規制要件",
      "数据保护 | data protection | 개인정보 보호 | データ保護",
      "隐私政策 | privacy policy | 개인정보 처리방침 | プライバシーポリシー",
      "风险控制 | risk control | 리스크 관리 | リスク管理",
      "许可证 | license | 라이선스 | ライセンス",
      "证据 | evidence | 증거 | 証拠",
      "诉讼 | litigation | 소송 | 訴訟",
    ]),
  },
];

const medicalGroups: GlossaryGroup[] = [
  {
    name: "临床与研究",
    terms: terms([
      "诊断 | diagnosis | 진단 | 診断",
      "治疗 | treatment | 치료 | 治療",
      "患者 | patient | 환자 | 患者",
      "症状 | symptom | 증상 | 症状",
      "剂量 | dosage | 용량 | 投与量",
      "不良反应 | adverse event | 이상 반응 | 有害事象",
      "临床试验 | clinical trial | 임상시험 | 臨床試験",
      "对照组 | control group | 대조군 | 対照群",
      "生物标志物 | biomarker | 바이오마커 | バイオマーカー",
      "知情同意 | informed consent | 설명 후 동의 | インフォームドコンセント",
    ]),
  },
  {
    name: "生物与数据",
    terms: terms([
      "样本 | sample | 샘플 | サンプル",
      "统计显著性 | statistical significance | 통계적 유의성 | 統計的有意性",
      "灵敏度 | sensitivity | 민감도 | 感度",
      "特异度 | specificity | 특이도 | 特異度",
      "基因表达 | gene expression | 유전자 발현 | 遺伝子発現",
      "细胞培养 | cell culture | 세포 배양 | 細胞培養",
      "伦理审查 | ethics review | 윤리 심의 | 倫理審査",
      "随访 | follow-up | 추적 관찰 | 経過観察",
    ]),
  },
];

const academicGroups: GlossaryGroup[] = [
  {
    name: "研究与论文",
    terms: terms([
      "研究问题 | research question | 연구 질문 | 研究課題",
      "研究方法 | methodology | 연구 방법 | 研究方法",
      "文献综述 | literature review | 문헌 검토 | 文献レビュー",
      "假设 | hypothesis | 가설 | 仮説",
      "理论框架 | theoretical framework | 이론적 프레임워크 | 理論的枠組み",
      "数据集 | dataset | 데이터셋 | データセット",
      "基线 | baseline | 베이스라인 | ベースライン",
      "消融实验 | ablation study | 제거 실험 | アブレーション実験",
      "统计显著性 | statistical significance | 통계적 유의성 | 統計的有意性",
      "可复现性 | reproducibility | 재현성 | 再現性",
    ]),
  },
  {
    name: "答辩表达",
    terms: terms([
      "论文 | thesis | 논문 | 論文",
      "学位论文 | dissertation | 학위 논문 | 学位論文",
      "研究贡献 | contribution | 연구 기여 | 研究貢献",
      "局限性 | limitation | 한계 | 限界",
      "研究伦理 | research ethics | 연구 윤리 | 研究倫理",
      "主要发现 | key finding | 주요 발견 | 主な知見",
      "未来工作 | future work | 향후 연구 | 今後の課題",
      "答辩委员会 | defense committee | 심사위원회 | 審査委員会",
      "同行评审 | peer review | 동료 심사 | 査読",
    ]),
  },
];

export const professionPresets: ProfessionPreset[] = [
  { id: "visual", name: "视觉传达 / 平面 / 品牌设计", groups: visualGroups },
  { id: "product", name: "产品经理 / 产品设计", groups: productGroups },
  { id: "software", name: "软件开发 / AI 工程", groups: softwareGroups },
  { id: "design", name: "UI/UX / 交互设计", groups: uxGroups },
  { id: "media", name: "3D / 视频 / 动效", groups: mediaGroups },
  { id: "marketing", name: "市场 / 品牌 / 广告", groups: marketingGroups },
  { id: "finance", name: "金融 / 会计 / 投资", groups: financeGroups },
  { id: "legal", name: "法律 / 合规", groups: legalGroups },
  { id: "medical", name: "医疗 / 生物", groups: medicalGroups },
  { id: "academic", name: "学术研究 / 论文答辩", groups: academicGroups },
];

export function professionTerms(preset: ProfessionPreset) {
  return [...new Set([...commonGroups, ...preset.groups].flatMap((group) => group.terms))].join(", ");
}

export function professionTermCount(preset: ProfessionPreset) {
  return professionTerms(preset).split(", ").length;
}

export function professionCategories(preset: ProfessionPreset) {
  return [...commonGroups, ...preset.groups].map((group) => group.name);
}
