-- 에코 인식(OCR)이 틀렸을 때 사용자가 동의하고 보내 준 신고. 어떤 옵션·숫자를 자주 틀리는지 모아 인식 정확도를 올리는 데 씁니다.
-- 계정·IP 같은 개인정보는 저장하지 않습니다(횟수 제한은 Redis에서 IP 해시로 하루만 셉니다).
-- 운영에만 쌓이는 데이터라 local-seed/dump-content.sh(로컬 → 운영 덮어쓰기) 대상이 아닙니다.
CREATE TABLE ocr_reports (
    id BIGSERIAL PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    source VARCHAR(16) NOT NULL,
    recognized JSONB NOT NULL,
    corrected JSONB NOT NULL,
    cost_image BYTEA,
    main_image BYTEA,
    sub_image BYTEA
);

CREATE INDEX idx_ocr_reports_created_at ON ocr_reports (created_at);
