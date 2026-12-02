# Keyper Context Lab

실제 Keyper 실행 구조는 **C 프로그램 → ONNX Runtime C API → 점수·경보**다. C 프로그램은 ONNX와 INI를 로컬에서 읽으며 웹이나 서버를 필요로 하지 않는다. 장치마다 입력 버퍼를 분리하고 ORT 세션 하나를 분석 워커에서 재사용한다. 자세한 계약은 [C 인수인계](integration/HANDOFF.md)를 따른다.

이 저장소의 웹 화면은 팀 설명과 비교 시연을 위한 도구다. **입력 비교**에서 진행률과 위험 점수 바, 추론 시간, 이벤트 32개를 확인할 수 있다. **모델 구조**에서는 입력 행렬 32×2, 실제 특성 5개, 가중치별 기여, 합산과 시그모이드를 단계별로 재생한다. 노드를 선택하거나 입력 간격을 바꾸면 실제 계산값과 점수가 갱신된다. `inspector.onnx`는 중간값을 보여주기 위한 사본이며 C에는 원본 `keyper-context-timing.onnx`를 넣는다. 타이핑 데이터는 현재 브라우저 메모리에서 처리된다.

## 로컬에서 실행

저장소 또는 ZIP을 푼 폴더에서 아래 명령을 실행한다.

```sh
python3 -m http.server 8879 --bind 127.0.0.1 --directory dist
```

브라우저에서 [로컬 테스트 화면](http://127.0.0.1:8879/)을 연다. 직접 입력은 키 누름·뗌 동작이 32개 쌓이면 첫 분석이 나오고 이후 16개마다 갱신한다. 합성 입력은 표본을 골라 버튼으로 채점한다. 오른쪽 네 체크박스는 Windows에서 넘어올 관측 신호를 브라우저에서 모의 입력한다.

## 모델과 자료

- `dist/model/keyper-context-timing.onnx`와 `.ini`를 Windows 앱의 ONNX 모드에서 사용한다.
- 공개 모델은 `dist/data/synthetic-timing.npz`의 학습 분할 2,700구간으로 학습했다. NPZ에는 시간 간격, 누름·뗌, 분할, 모의 시나리오, 연구용 라벨이 있다.
- `dist/data/examples.json`은 평가 분할에서 선택한 시연 입력과 CPU 기준 점수다.
- [팀 C 프로그램 인수인계](integration/HANDOFF.md)에 입출력 계약, 장치 상태, 경보 규칙, Windows 검증 순서가 있다.

공개 데이터셋 PROSODY의 사람 타이핑 48개 원본 표본에서 겹침이 있는 3,866개 구간을 독립 평가했다. 중간 민감도에서 기존 모델 9건, HID 연구 모델 1건, 공개 모델 0건의 경보가 나왔다. 기존 팀 Windows 자료를 다시 확인했을 때 공개 모델은 일반 타이핑 177개 구간에서 0건, 길게 누르기 23개 구간에서 11건의 경보가 나왔다. 합성 평가와 출처·검증 범위는 [평가 문서](integration/EVALUATION.md)에 있다.

## 개발 검증

```sh
node --test tests/context.test.mjs
cc -std=c11 -Wall -Wextra -Werror -Iintegration tests/context_test.c integration/keyper_context.c -lm -o /tmp/keyper-context-test
/tmp/keyper-context-test
python3 -m pip install -r model/requirements.txt
python3 model/export_inspector.py
python3 tests/inspector_test.py
python3 model/train.py
python3 model/evaluate_prosody.py
```

시연에 포함된 ONNX Runtime Web 1.23.2의 배포 조건은 `dist/vendor/`의 라이선스와 제3자 고지를 확인한다.
