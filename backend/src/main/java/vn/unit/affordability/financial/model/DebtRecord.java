package vn.unit.affordability.financial.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

@Entity
@Table(name = "debt_records")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class DebtRecord {

    @Id
    @Column(name = "id", length = 36, nullable = false)
    private String id;

    @Column(name = "dossier_id", length = 36, nullable = false)
    private String dossierId;

    @Column(name = "dossier_version", nullable = false)
    @Builder.Default
    private Long dossierVersion = 0L;

    @Column(name = "lender_name", length = 255, nullable = false)
    private String lenderName;

    @Column(name = "debt_type", length = 32, nullable = false)
    private String debtType;

    @Column(name = "principal_amount", precision = 18, scale = 2, nullable = false)
    @Builder.Default
    private BigDecimal principalAmount = BigDecimal.ZERO;

    @Column(name = "outstanding_balance", precision = 18, scale = 2, nullable = false)
    private BigDecimal outstandingBalance;

    @Column(name = "interest_rate", precision = 6, scale = 3, nullable = false)
    @Builder.Default
    private BigDecimal interestRate = BigDecimal.ZERO;

    @Column(name = "monthly_payment", precision = 18, scale = 2, nullable = false)
    private BigDecimal monthlyPayment;

    @Column(name = "remaining_months", nullable = false)
    @Builder.Default
    private Integer remainingMonths = 0;

    @Column(name = "status", length = 24, nullable = false)
    @Builder.Default
    private String status = "ACTIVE";

    @Column(name = "idempotency_key", length = 128, unique = true)
    private String idempotencyKey;

    @Column(name = "created_by", length = 64)
    private String createdBy;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;
}
