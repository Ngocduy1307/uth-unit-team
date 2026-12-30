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

import java.math.BigDecimal;
import java.time.OffsetDateTime;

@Entity
@Table(
    name = "calculation_results",
    uniqueConstraints = {
        @UniqueConstraint(
            name = "uq_calculation_results_dossier_version",
            columnNames = {"dossier_id", "analysis_version"}
        )
    }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CalculationResult {

    @Id
    @Column(name = "id", length = 36, nullable = false)
    private String id;

    @Column(name = "dossier_id", length = 36, nullable = false)
    private String dossierId;

    @Column(name = "analysis_version", nullable = false)
    private Integer analysisVersion;

    @Column(name = "policy_version_id", length = 36, nullable = false)
    private String policyVersionId;

    @Column(name = "dossier_version", nullable = false)
    private Long dossierVersion;

    @Column(name = "status", length = 32, nullable = false)
    @Builder.Default
    private String status = "VALID";

    @Column(name = "policy_outcome", length = 32, nullable = false)
    private String policyOutcome;

    @Column(name = "eligible_net_income", precision = 18, scale = 2, nullable = false)
    private BigDecimal eligibleNetIncome;

    @Column(name = "declared_living_expenses", precision = 18, scale = 2, nullable = false)
    private BigDecimal declaredLivingExpenses;

    @Column(name = "floor_living_expenses", precision = 18, scale = 2, nullable = false)
    private BigDecimal floorLivingExpenses;

    @Column(name = "effective_living_expenses", precision = 18, scale = 2, nullable = false)
    private BigDecimal effectiveLivingExpenses;

    @Column(name = "existing_debt_service", precision = 18, scale = 2, nullable = false)
    private BigDecimal existingDebtService;

    @Column(name = "proposed_loan_amount", precision = 18, scale = 2, nullable = false)
    private BigDecimal proposedLoanAmount;

    @Column(name = "proposed_loan_tenor_months", nullable = false)
    private Integer proposedLoanTenorMonths;

    @Column(name = "proposed_interest_rate", precision = 5, scale = 2, nullable = false)
    private BigDecimal proposedInterestRate;

    @Column(name = "proposed_loan_payment", precision = 18, scale = 2, nullable = false)
    private BigDecimal proposedLoanPayment;

    @Column(name = "failure_reason", columnDefinition = "TEXT")
    private String failureReason;

    @Column(name = "frozen_at")
    private OffsetDateTime frozenAt;

    @Column(name = "created_by", length = 64, nullable = false)
    private String createdBy;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;
}
