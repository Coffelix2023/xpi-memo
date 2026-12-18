# Spec Delta

## ADDED Requirements

### Requirement: Automatic recall MUST expose operation-level delivery evidence

系统 MUST 按一次自动召回汇总有界诊断，区分后端执行、原始候选、合并去重、画像来源排除、排序与预算、安全过滤和普通记忆最终交付。新增证据 MUST 仅使用操作标识、枚举、计数和耗时，不包含查询、正文、来源标识或路径。

#### Scenario: Parallel queries share candidates

- **WHEN** 同一次操作的两次检索各命中同一条普通记忆且该条通过所有筛选
- **THEN** 诊断显示一次操作、两次查询、两次原始命中、合并后一条和最终一条，墙钟耗时只统计一次

#### Scenario: Candidate removed after retrieval

- **WHEN** 有原始命中但没有普通记忆交付
- **THEN** 诊断区分画像覆盖、排序或预算省略、安全过滤的减少量，不将其归为原始零命中

#### Scenario: Missing or failed retrieval

- **WHEN** 未执行后端、查询部分失败、全部失败或成功但无候选
- **THEN** 四种状态可区分，失败查询不作为成功空结果，部分成功保留可用结果

#### Scenario: Legacy evidence is incomplete

- **WHEN** 旧记录仅含最终结果数或缺少操作标识
- **THEN** 保留原值，缺失阶段显示未知，无法归并的记录不计入独立操作样本

### Requirement: Projection delivery MUST explain omissions by scope

系统 MUST 在现有可见范围内分别说明全局与当前项目画像的交付、跳过或省略原因，区分刷新活动与实际交付。

#### Scenario: Budget permits only one projection

- **WHEN** 全局画像交付而当前项目画像因字符预算不足被省略
- **THEN** 诊断分别显示两者的结果、预算和所需字符数，项目画像不计为缺失或成功

#### Scenario: Evidence unavailable

- **WHEN** 当前项目不可用或没有可信刷新证据
- **THEN** 对应状态显示不可用或未知，不读取无关项目，不触发刷新或提取
