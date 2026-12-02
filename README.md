# Keyper Context Lab

직접 타이핑과 합성 입력을 브라우저의 같은 ONNX 모델에 넣어 비교한다. **입력 비교**에서 진행률과 위험 점수 바, 추론 시간, 이벤트 32개와 실제 ONNX 입력값을 확인할 수 있다. **모델 구조**에서는 ONNX 입력 처리와 Windows 관측 신호가 경보 판단에서 만나는 흐름을 볼 수 있다. 타이핑 데이터는 현재 브라우저 메모리에서 처리된다.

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
python3 model/train.py
python3 model/evaluate_prosody.py
```

시연에 포함된 ONNX Runtime Web 1.23.2의 배포 조건은 `dist/vendor/`의 라이선스와 제3자 고지를 확인한다.
