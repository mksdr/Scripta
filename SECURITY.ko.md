# 보안 정책

보안은 Scripta의 최우선 가치입니다. 이 문서는 Scripta의 보안 설계, 솔직한 한계점, HTTP 보안 태세 및 취약점 제보 방법을 설명합니다.

## 지원 버전

| 버전             | 지원 여부 |
| :--------------- | :-------- |
| `0.1.x` (`main`) | 예        |

## 취약점 제보

보안 취약점이 의심되는 경우 공개 GitHub 이슈를 **열지 마십시오**.

메인테이너에게 [scripta@mksdr.bid](mailto:scripta@mksdr.bid)로 이메일을 보내 비공개로 제보해 주세요. 다음 내용을 포함해 주시기 바랍니다:

- 취약점과 영향에 대한 명확한 설명
- 재현 단계 또는 개념 증명(PoC)
- 영향을 받는 컴포넌트 (`packages/crypto`, `packages/protocol`, `apps/api`, `apps/web`)

제보 접수 후 72시간 이내에 확인 응답을 드리고, 수정 사항이 검증된 후 공개 일정을 조율하는 것을 목표로 합니다.

## 보안 아키텍처 요약

1. **인증된 암호화 (AES-256-GCM)**
   - 256비트 키, 매 생성 및 수정 시 새로운 96비트 CSPRNG 논스(`crypto.getRandomValues`), 128비트 인증 태그를 사용합니다.
   - 서버는 암호화된 노트 수정 시 이전 논스 재사용을 명시적으로 거부합니다(`400 NONCE_REUSED`).
   - 정규 바이너리 추가 인증 데이터(AAD)가 `cryptoVersion`, `encryptionMode`, `noteId`, `slug` 및 모드별 파라미터(공개 모드의 `keyVersion`, 비밀번호 모드의 `kdfParams` + `salt`)를 바인딩하여 암호문 이식 및 파라미터 변조를 방지합니다.
2. **비밀번호 키 파생 (Argon2id)**
   - 전용 Web Worker에서 실행되는 WebAssembly(`hash-wasm`) 기반 클라이언트 측 Argon2id를 사용합니다.
   - 기본 v1 파라미터: `64 MiB` 메모리(`65536 KiB`), `3`회 반복, `parallelism = 1`, `128비트` 무작위 솔트.
   - 악의적인 서버 파라미터 DoS 공격을 방어하기 위해 KDF 실행 전에 엄격한 파라미터 상한(`memoryKiB <= 65536`, `iterations <= 5`, `memoryKiB * iterations <= 262144`)을 적용합니다.
3. **분리된 소유권 (관리 토큰)**
   - 브라우저에서 로컬로 생성된 256비트 무작위 토큰이며, 생성/교체 시 SHA-256 해시만 전송되어 PostgreSQL에 저장됩니다.
   - 상수 시간(constant-time)으로 검증되며, 권한이 필요한 수정/삭제 요청에서만 `Authorization: Bearer`로 전송됩니다.
   - 관리 토큰을 보유하더라도 키 모드 또는 비밀번호 모드 노트의 복호화 권한은 **절대** 부여되지 않습니다.
4. **URL 프래그먼트 위생 관리**
   - 민감한 프래그먼트(`#key=...`, `#manage=...`)는 React 메모리 상태로만 파싱되며(`localStorage`에 절대 기록되지 않음), `history.replaceState`를 통해 주소창에서 즉시 제거됩니다.
   - 읽기 링크(Read Link)와 비공개 관리 링크(PRIVATE Management Link)는 시각적으로 분리되어 있으며, 관리 링크는 기본적으로 마스킹 처리됩니다.
5. **Markdown 및 XSS 강화**
   - 원시 HTML은 비활성화되어 있습니다(`rehype-raw`는 의도적으로 설치하지 않았습니다).
   - `rehype-sanitize`가 엄격한 AST 허용 목록을 적용하며, `urlTransform`은 `https:`, `http:`, `mailto:` 및 `#` 앵커만 허용합니다.
   - 추적 픽셀과 IP 유출을 방지하기 위해 Markdown 렌더러와 CSP `img-src 'self'` 양쪽에서 외부 이미지를 차단합니다.

## 콘텐츠 보안 정책(CSP) 및 예외 사항

Scripta는 Worker 응답과 정적 자산(`apps/web/public/_headers`) 모두에 엄격한 CSP를 적용합니다:

```text
default-src 'none';
script-src 'self' 'wasm-unsafe-eval';
style-src 'self' 'unsafe-inline';
img-src 'self';
font-src 'self';
connect-src 'self';
worker-src 'self';
object-src 'none';
frame-src 'none';
frame-ancestors 'none';
base-uri 'self';
form-action 'self';
upgrade-insecure-requests
```

문서화된 최소 예외 사항:

- **`script-src 'wasm-unsafe-eval'`**: 최신 브라우저에서 `hash-wasm` Argon2id WebAssembly 모듈을 컴파일/인스턴스화하는 데 필요합니다. `'unsafe-eval'`과 달리 `eval()`, `new Function()`, 문자열-JS 실행은 허용하지 **않습니다**.
- **`style-src 'unsafe-inline'`**: CodeMirror 6(`style-mod`)가 에디터 레이아웃과 구문 토큰을 위해 범위가 지정된 `<style>` 요소를 동적으로 주입하기 때문에 필요합니다. 모든 스크립트 실행은 여전히 `'self'`로 엄격하게 제한됩니다.

## 솔직한 한계점 (Scripta가 주장하지 않는 것)

- **침해된 서버 / 악의적인 프론트엔드 업데이트**: 브라우저 기반 클라이언트 측 암호화는 키나 비밀번호를 탈취하도록 변조된 JavaScript를 제공하는 악의적이거나 침해된 서버로부터 보호할 수 없습니다.
- **침해된 클라이언트 환경**: 브라우저 확장 프로그램, 사용자 기기의 악성코드 또는 엿보기(shoulder-surfing)로 인해 메모리 내 평문이나 비밀 값이 노출될 수 있습니다.
- **아직 독립 감사를 받지 않음**: Scripta는 아직 독립적인 제3자 보안 또는 암호화 감사를 거치지 않았습니다. 인증된 보안이나 절대적인 "영지식(zero-knowledge)" 보장을 주장하지 않습니다.
- **공개 모드는 E2EE가 아님**: 공개 노트는 URL을 아는 누구나 읽을 수 있으며, 서버 측 AES-256-GCM 암호화는 데이터베이스 침해에 대해서만 보호합니다.
- **약한 비밀번호**: 공격자가 저장된 암호문을 획득하고 사용자가 약한 비밀번호를 선택한 경우, 비밀번호 모드 노트는 오프라인 무차별 대입(brute-force) 공격에 취약합니다.

전체 분석은 [docs/threat-model.ko.md](docs/threat-model.ko.md) 및 [docs/encryption.ko.md](docs/encryption.ko.md)를 참고하세요.
