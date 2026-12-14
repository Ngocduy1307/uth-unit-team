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
import java.time.LocalDate;
import java.time.OffsetDateTime;

@Entity
@Table(name = "payroll_records")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PayrollRecord {

    @Id
    @Column(name = "id", length = 36, nullable = false)
    private String id;

    @Column(name = "dossier_id", length = 36, nullable = false)
    private String dossierId;

    @Column(name = "employer_name", length = 255, nullable = false)
    private String employerName;

    @Column(name = "pay_period", length = 7, nullable = false)
    private String payPeriod;

    @Column(name = "pay_date")
    private LocalDate payDate;

    @Column(name = "gross_salary", precision = 18, scale = 2)
    private BigDecimal grossSalary;

    @Column(name = "net_salary", precision = 18, scale = 2, nullable = false)
    private BigDecimal netSalary;

    @Column(name = "allowances", precision = 18, scale = 2, nullable = false)
    @Builder.Default
    private BigDecimal allowances = BigDecimal.ZERO;

    @Column(name = "deductions", precision = 18, scale = 2, nullable = false)
    @Builder.Default
    private BigDecimal deductions = BigDecimal.ZERO;

    @Column(name = "currency", length = 3, nullable = false)
    @Builder.Default
    private String currency = "VND";

    @Column(name = "source", length = 32, nullable = false)
    @Builder.Default
    private String source = "MANUAL";

    @Column(name = "evidence_id", length = 36)
    private String evidenceId;

    @Column(name = "notes", length = 500)
    private String notes;

    @Column(name = "created_by", length = 64)
    private String createdBy;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;
}
