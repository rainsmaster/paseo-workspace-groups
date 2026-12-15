# 작업 그룹(Simple Groupy) for Paseo

[English](README.md)

작업을 직접 만든 그룹으로 나눠 보여 주는 [Paseo](https://paseo.sh) 사이드바 보기입니다.

![그룹으로 나눈 작업](assets/screenshot-ko.png)

## 기능

- 이름과 색이 있는 그룹. 작업을 끌어 그룹 사이로 옮기고 직접 순서를 정하거나, 행 메뉴에서 그룹을 고릅니다. ⌘-클릭으로 여러 개를 고릅니다.
- 새 작업 화면의 그룹 칸, 에이전트가 만든 작업을 그 작업의 그룹에 넣는 옵션.
- 목록을 거르는 상태별 개수(답 필요, 실패, 검토, 실행 중, 대기 중), 이름 검색, 그룹 접기, 끝난 지 오래된 작업 접기.
- ⌘J 로 다음에 확인할 작업 열기. 열었던 작업 사이 뒤로, 앞으로, 그리고 켜서 쓰는 ⌘1부터 ⌘9, ⌘[ ⌘] 단축키.
- 모델, 컨텍스트 크기, 폴더, 마지막 지시와 답변을 보여 주는 마우스 카드.
- 작업을 열지 않고 행 메뉴에서 보내는 한 줄 지시.
- Paseo 터미널에서 띄운 Claude Code 도 상태, 미리 보기, 지시를 지원.
- Paseo 언어 설정을 따르는 영어, 한국어.

## 설치

데몬에서 플러그인을 켜 둡니다(설정 → 플러그인). 그다음 실행합니다.

```sh
paseo plugin add git:rainsmaster/paseo-workspace-groups
```

허용 요청이 나오면 이 기기에서 플러그인을 허용합니다. 설정 → 사이드바에서 **그룹별 작업**을 고른 뒤 사이드바 상단의 **관리**에서 첫 그룹을 만듭니다. macOS 호스트에서 Paseo 0.18.2 이상이 필요합니다.

## 읽는 것과 실행하는 것

| 대상 | 용도 |
| --- | --- |
| `~/.claude/sessions/*.json`, 5초마다 | Paseo 터미널에서 실행 중인 `claude` 의 상태 |
| `ps -Eww -o command= -p <pid>`, `claude` 프로세스마다 한 번 | 그 `PASEO_WORKSPACE_ID` 와 `PASEO_TERMINAL_ID`, tmux, screen, Zellij 안인지 여부(그렇다면 다루지 않음). 환경 변수의 다른 값은 남기지 않음 |
| `ps -o stat= -p <pid>` | `claude` 가 앞에서 실행 중일 때만 지시 입력 |
| `~/.claude/projects/*/*.jsonl`, 끝에서부터 | 마우스 카드의 마지막 지시와 답변 |
| `open -a Finder <폴더>` | Finder에서 열기 |

플러그인은 Claude Code 파일을 읽기만 하며 직접 네트워크 요청을 보내지 않습니다. 미리 보기는 Paseo가 요청한 기기로 전달합니다. 릴레이로 연결한 경우에는 릴레이를 거칩니다. 한 줄 지시를 보내면 에이전트나 터미널의 Claude Code가 설정된 모델 제공업체로 지시를 전달할 수 있습니다.

그룹과 옵션은 호스트의 플러그인 설정에 저장합니다. 접은 그룹과 마지막으로 고른 그룹은 기기마다 저장합니다. 작업별 그룹과 직접 정렬 위치는 작업 메타데이터의 `workspace-groups.group`, `workspace-groups.rank`에 저장합니다.

Claude Code 2.1.337 로 확인했습니다.

## 개발

```sh
git clone https://github.com/rainsmaster/paseo-workspace-groups.git
cd paseo-workspace-groups
npm install
npm run typecheck
npm test
paseo plugin install "$PWD"
paseo plugin reload workspace-groups   # 고칠 때마다
```

| 경로 | 내용 |
| --- | --- |
| `client/sidebar.tsx` | 사이드바 보기 |
| `client/model.ts` | 구역, 정렬, 끌기 순위, 상태, 방문 기록 |
| `client/task-row.tsx`, `client/workspace-menu.tsx` | 행, 행 메뉴, 한 줄 지시 |
| `client/groups-screen.tsx`, `client/options.tsx` | 그룹 관리와 옵션 |
| `client/web.ts` | 데스크톱 앱과 브라우저의 끌기, 마우스 올림, 움직임, 단축키 |
| `client/text.ts` | 번역 |
| `server/conversations.ts`, `server/transcript.ts` | 터미널 `claude` 세션과 대화 기록 읽기 |
| `shared/settings.ts`, `shared/rpc.ts` | 설정과 RPC 계약 |

## 라이선스

MIT
