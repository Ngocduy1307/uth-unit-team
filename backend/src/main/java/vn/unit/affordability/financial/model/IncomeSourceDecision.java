package vn.unit.affordability.financial.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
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
@Table(
    name = "income_source_decisions",
    uniqueConstraints = {
        @UniqueConstraint(
            name = "uq_income_source_decision",
            columnNames = {"dossier_id", "source_key"}
        )
    }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class IncomeSourceDecision {

    @Id
    @Column(name = "id", length = 36, nullable = false)
    private String id;

    @Column(name = "dossier_id", length = 36, nullable = false)
    private String dossierId;

    @Column(name = "source_key", length = 64, nullable = false)
    private String sourceKey;

    @Column(name = "source_name", length = 128, nullable = false)
    private String sourceName;

    @Column(name = "monthly_amount", precision = 18, scale = 2, nullable = false)
    @Builder.Default
    private BigDecimal monthlyAmount = BigDecimal.ZERO;

    @Column(name = "evidence_label", length = 255, nullable = false)
    private String evidenceLabel;

    @Column(name = "status", length = 32, nullable = false)
    @Builder.Default
    private String status = "NEEDS_REVIEW";

    @Column(name = "note", columnDefinition = "TEXT")
    private String note;

    @Column(name = "reviewed_by", length = 64)
    private String reviewedBy;

    @Column(name = "reviewed_at")
    private OffsetDateTime reviewedAt;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;
}
