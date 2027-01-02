package vn.unit.affordability.dossier.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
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
@Table(name = "dossiers")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Dossier {

    @Id
    @Column(name = "id", length = 36, nullable = false)
    private String id;

    @Column(name = "application_id", length = 64, nullable = false, unique = true)
    private String applicationId;

    @Column(name = "applicant_id", length = 64, nullable = false)
    private String applicantId;

    @Column(name = "applicant_name", length = 255, nullable = false)
    private String applicantName;

    @Column(name = "bank_code", length = 32, nullable = false)
    private String bankCode;

    @Column(name = "status", length = 32, nullable = false)
    @Builder.Default
    private String status = "DRAFT";

    @Column(name = "maker_id", length = 64)
    private String makerId;

    @Column(name = "checker_id", length = 64)
    private String checkerId;

    @Column(name = "analysis_date")
    private LocalDate analysisDate;

    @Column(name = "loan_product", length = 64)
    private String loanProduct;

    @Column(name = "requested_amount", precision = 18, scale = 2)
    private BigDecimal requestedAmount;

    @Column(name = "requested_tenor_months")
    private Integer requestedTenorMonths;

    @Column(name = "proposed_interest_rate", precision = 5, scale = 2)
    private BigDecimal proposedInterestRate;

    @Column(name = "monthly_declared_living_expense", precision = 18, scale = 2)
    private BigDecimal monthlyDeclaredLivingExpense;

    @Column(name = "declared_monthly_income", precision = 18, scale = 2)
    private BigDecimal declaredMonthlyIncome;

    @Column(name = "external_case_id", length = 64)
    private String externalCaseId;

    @Column(name = "intake_source", length = 32, nullable = false)
    @Builder.Default
    private String intakeSource = "MANUAL";

    @Column(name = "submitted_at")
    private OffsetDateTime submittedAt;

    @Column(name = "reviewed_at")
    private OffsetDateTime reviewedAt;

    @Column(name = "checker_comment", columnDefinition = "TEXT")
    private String checkerComment;

    @Column(name = "workflow_instance_key")
    private Long workflowInstanceKey;

    @Column(name = "submitted_analysis_version")
    private Integer submittedAnalysisVersion;

    @Column(name = "frozen_at")
    private OffsetDateTime frozenAt;

    @Column(name = "is_shadow", nullable = false)
    @Builder.Default
    private Boolean isShadow = Boolean.FALSE;

    @Column(name = "shadow_tenant_id", length = 64)
    private String shadowTenantId;

    @Version
    @Column(name = "version", nullable = false)
    @Builder.Default
    private Long version = 0L;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;
}
