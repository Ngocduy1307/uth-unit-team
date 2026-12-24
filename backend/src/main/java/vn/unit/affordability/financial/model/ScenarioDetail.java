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
    name = "scenario_details",
    uniqueConstraints = {
        @UniqueConstraint(
            name = "uq_scenario_details_calc_type",
            columnNames = {"calculation_result_id", "scenario_type"}
        )
    }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ScenarioDetail {

    @Id
    @Column(name = "id", length = 36, nullable = false)
    private String id;

    @Column(name = "calculation_result_id", length = 36, nullable = false)
    private String calculationResultId;

    @Column(name = "scenario_type", length = 32, nullable = false)
    private String scenarioType;

    @Column(name = "adjusted_income", precision = 18, scale = 2, nullable = false)
    private BigDecimal adjustedIncome;

    @Column(name = "effective_expense", precision = 18, scale = 2, nullable = false)
    private BigDecimal effectiveExpense;

    @Column(name = "existing_debt_service", precision = 18, scale = 2, nullable = false)
    private BigDecimal existingDebtService;

    @Column(name = "proposed_loan_payment", precision = 18, scale = 2, nullable = false)
    private BigDecimal proposedLoanPayment;

    @Column(name = "total_debt_service", precision = 18, scale = 2, nullable = false)
    private BigDecimal totalDebtService;

    @Column(name = "residual_rt", precision = 18, scale = 2, nullable = false)
    private BigDecimal residualRt;

    @Column(name = "dti_qt", precision = 8, scale = 4, nullable = false)
    private BigDecimal dtiQt;

    @Column(name = "policy_status", length = 32, nullable = false)
    private String policyStatus;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;
}
