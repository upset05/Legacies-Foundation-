CREATE TABLE IF NOT EXISTS applicant_accounts (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    email VARCHAR(254) NOT NULL,
    password_hash VARCHAR(255) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_applicant_accounts_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS applications (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    applicant_id BIGINT UNSIGNED NULL,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(254) NOT NULL,
    country VARCHAR(100) NOT NULL,
    city VARCHAR(120) NOT NULL,
    studio_name VARCHAR(160) NOT NULL,
    craft VARCHAR(80) NOT NULL,
    portfolio VARCHAR(2000) NOT NULL,
    bio VARCHAR(800) NOT NULL,
    why_legacies VARCHAR(800) NOT NULL,
    samples VARCHAR(2000) NOT NULL DEFAULT '',
    status ENUM('submitted', 'in_review', 'accepted', 'declined') NOT NULL DEFAULT 'submitted',
    consent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY ix_applications_status_created (status, created_at),
    KEY ix_applications_applicant (applicant_id),
    CONSTRAINT fk_applications_applicant
        FOREIGN KEY (applicant_id) REFERENCES applicant_accounts (id)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS applicant_tokens (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    applicant_id BIGINT UNSIGNED NOT NULL,
    token_hash CHAR(64) NOT NULL,
    purpose ENUM('setup', 'reset') NOT NULL,
    expires_at DATETIME NOT NULL,
    used_at DATETIME NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_applicant_tokens_hash (token_hash),
    KEY ix_applicant_tokens_account_purpose (applicant_id, purpose, expires_at),
    CONSTRAINT fk_applicant_tokens_account
        FOREIGN KEY (applicant_id) REFERENCES applicant_accounts (id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS email_notifications (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    application_id BIGINT UNSIGNED NULL,
    notification_type ENUM('application_received', 'admin_new_application', 'accepted', 'declined', 'password_reset') NOT NULL,
    recipient VARCHAR(254) NOT NULL,
    delivery_status ENUM('sent', 'failed') NOT NULL,
    provider_error VARCHAR(255) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY ix_email_notifications_application (application_id, delivery_status, created_at),
    CONSTRAINT fk_email_notifications_application
        FOREIGN KEY (application_id) REFERENCES applications (id)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
