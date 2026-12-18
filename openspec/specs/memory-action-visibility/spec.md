# memory action visibility Specification

## Purpose

让用户能够在不被打断的情况下知道记忆动作是否发生、是否生成候选以及是否失败，同时保留低噪声、可配置和可审计的状态反馈。

## Requirements

### Requirement: Memory actions MUST expose bounded transient status

记忆捕获、候选生成、确认、拒绝、失败和降级 MUST 产生短暂、可区分的状态提示，且提示不得包含记忆正文、凭据或敏感内容。

#### Scenario: Explicit memory is captured
- **WHEN** a memory action completes successfully
- **THEN** the user MUST see a bounded transient status with action type and outcome
- **AND THEN** the status MUST disappear without blocking the active Pi interaction
### Requirement: Visibility MUST be configurable

系统 MUST 支持流光显示、灰度显示和不显示三种状态提示等级；配置改变不得改变记忆治理结果。

#### Scenario: User disables transient status
- **WHEN** the user selects the no-display level
- **THEN** memory capture and governance MUST continue unchanged
- **AND THEN** detailed outcome MUST remain available through status or audit surfaces
### Requirement: Candidate confirmation MUST be the only interruptive path

普通捕获、成功、降级和失败状态 MUST NOT 强制打开咨询框；只有需要用户确认的候选 MAY 打开现有确认界面。

#### Scenario: Derived proposal needs review
- **WHEN** a T2 proposal requires confirmation under T1 policy
- **THEN** the system MAY open the existing candidate review surface
- **AND THEN** the user MUST be able to store, defer, or reject it
### Requirement: Failure status MUST identify safe recovery

当 T2 或其模型/索引不可用时，状态 MUST 表明失败或降级，并指向可用的 baseline recall；失败不得阻塞当前会话。

#### Scenario: T2 backend is unavailable
- **WHEN** an optional T2 backend cannot start or returns an error
- **THEN** the user MUST receive a bounded degraded-status indication
- **AND THEN** xpi-memo MUST continue using its existing backend fallback chain

### Requirement: Automatic recall status MUST reflect delivered blocks

启用提示时，终端和注入上下文的状态行 MUST 共享最终交付摘要，分别标明普通记忆条数、派生画像数和偏好摘要是否存在。仅成功且所有块均为空时可显示「无相关记忆」。提示 MUST 保持短小、无正文并遵守现有静默设置。

#### Scenario: Projection only
- **WHEN** 普通记忆为零且仅交付一条全局画像
- **THEN** 两处提示均表明交付一条画像，不显示「无相关记忆」

#### Scenario: Profile only or mixed delivery
- **WHEN** 仅交付偏好摘要，或它与普通记忆及画像共同交付
- **THEN** 提示标明摘要存在，普通记忆与画像按各自实际交付数显示，摘要不重复计入普通条数

#### Scenario: Empty successful delivery
- **WHEN** 检索成功且所有记忆块均为空
- **THEN** 两处提示均可显示「无相关记忆」

#### Scenario: Failure and silence
- **WHEN** 后端全部失败或用户关闭可见提示
- **THEN** 失败沿用安全失败提示，关闭可见提示时不新增可见消息，均不伪报成功空结果
