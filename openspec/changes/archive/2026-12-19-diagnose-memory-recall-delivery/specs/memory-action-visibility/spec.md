# Spec Delta

## ADDED Requirements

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
