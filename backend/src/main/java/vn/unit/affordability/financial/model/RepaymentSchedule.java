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

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;

@Entity
@Table(name = "repayment_schedules")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RepaymentSchedule {

    @Id
    @Column(name = "id", length = 36, nullable = false)
    private String id;

    @Column(name = "debt_record_id", length = 36, nullable = false)
    private String debtRecordId;

    @Column(name = "dossier_id", length = 36, nullable = false)
    private String dossierId;

    @Column(name = "installment_number", nullable = false)
    private Integer installmentNumber;

    @Column(name = "due_date", nullable = false)
    private LocalDate dueDate;

    @Column(name = "principal_due", precision = 18, scale = 2, nullable = false)
    @Builder.Default
    private BigDecimal principalDue = BigDecimal.ZERO;

    @Column(name = "interest_due", precision = 18, scale = 2, nullable = false)
    @Builder.Default
    private BigDecimal interestDue = BigDecimal.ZERO;

    @Column(name = "total_due", precision = 18, scale = 2, nullable = false)
    private BigDecimal totalDue;

    @Column(name = "status", length = 24, nullable = false)
    @Builder.Default
    private String status = "UPCOMING";

    @Column(name = "paid_at")
    private OffsetDateTime paidAt;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;
}
