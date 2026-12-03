# Keyper v1 · v2 모델 비교

웹 상단에서 **v1 / v2**를 선택한다. 기본값은 첨부된 v2다. 입력 비교와 모델 구조 페이지를 오가도 선택이 URL에 유지된다. 버전을 바꾸면 입력 버퍼와 점수가 초기화된다.

| 모델 | 입력 | 특징 | 이동 간격 | 초기화 공백 |
| --- | --- | --- | --- | --- |
| v1 `keyper-regularity-1` | float32 [1,32,2] | 평균 속도, 상대 변동, 누름 비율의 불균형 | 16 | 3초 초과 |
| v2 `keyper-regularity-2` | float32 [1,16,2] | 중앙값, 누름·뗌 그룹별 대표값·MAD, 누름 비율의 불균형 | 8 | 10초 초과 |

두 모델은 모두 로지스틱 회귀다. `Keyper_AI모델병합_수정.zip`과 `Keyper_AI모델v2.zip`의 모델·INI를 그대로 복사했다. 두 C 계약의 예제 경보 기준은 낮음 0.85 / 중간 0.70 / 높음 0.55이며, 이번 웹 수정에서 재학습이나 임계값 보정은 하지 않았다. 이전 웹의 5개 특징 연구 모델은 `dist/model/`에 보관하며 v1로 표시하지 않는다.

## 화면

- **입력 비교**: 직접 타이핑과 선택한 버전의 합성 기준 표본을 채점한다. 점수 바, 진행률, 원본 ONNX 추론 시간, 화면 반영 시간과 입력 행을 확인할 수 있다.
- **모델 구조**: 실제 ONNX의 중간 특징, 가중치, 기여, 합산과 시그모이드를 재생한다. 이벤트 간격을 조절하면 재계산한다. v2의 제외 마스크도 실제 ONNX 출력으로 표시한다.
- 키 이름과 문자열은 수집하지 않는다. 타이핑은 현재 브라우저 메모리에서 처리된다. Windows 관측 체크박스는 추가 연동을 설명하는 모의 규칙이며, 실제 C 앱의 셸 관측 연동을 검증한 기능이 아니다.

## C 프로그램에서 사용

실제 실행은 **C → ONNX Runtime C API → 점수**이며 웹·서버가 필요 없다. `dist/models/v1/` 또는 `dist/models/v2/`의 `model.onnx`와 `model.ini`를 함께 사용한다. 입력 이름은 `events`, 출력은 `risk_score`이며, `delta_ms/100`과 누름 1 / 뗌 0을 넣는다. 자세한 내용은 [버전별 계약](integration/VERSIONS.md)을 참고한다. `inspector.onnx`는 중간값을 보여주는 웹 전용 사본이므로 단일 출력 C 어댑터에는 넣지 않는다.

## 로컬 실행

```sh
python3 -m http.server 8879 --bind 127.0.0.1 --directory dist
```

[입력 비교](http://127.0.0.1:8879/?version=v2), [구조 시각화](http://127.0.0.1:8879/model.html?version=v2)를 연다.

## 검증과 재생성

```sh
python3 -m pip install -r model/requirements.txt
python3 tests/version_models_test.py
python3 model/build_version_assets.py /path/to/v1.zip /path/to/v2.zip
```

v1 9개, v2 14개의 첨부 기준 입력을 CPU와 브라우저에서 확인했다. 이는 수치 일치 검사이며 실제 공격 탐지율 평가가 아니다. 버전마다 입력 길이와 표본이 달라 두 점수를 동일 구간에 대한 일대일 비교로 해석해서는 안 된다. 입력 비교의 데이터 링크는 선택한 버전의 기준 표본을 제공한다. 과거 연구 모델의 학습·독립 평가 자료는 `integration/EVALUATION.md`에 남아 있으며 현재 두 C 계약에 대한 새 평가 결과가 아니다.

ONNX Runtime Web 1.23.2 배포 고지는 `dist/vendor/`에 있다.
