package vn.unit.affordability.financial.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CalculateDossierRequest {

    @DecimalMin(value = "0.00", message = "eligibleNetIncome must be >= 0")
    private BigDecimal eligibleNetIncome;

    @DecimalMin(value = "0.00", message = "declaredLivingExpenses must be >= 0")
    private BigDecimal declaredLivingExpenses;

    @DecimalMin(value = "0.00", message = "floorLivingExpenses must be >= 0")
    private BigDecimal floorLivingExpenses;

    @DecimalMin(value = "0.00", message = "existingDebtService must be >= 0")
    private BigDecimal existingDebtService;

    @DecimalMin(value = "1000000.00", message = "proposedLoanAmount must be >= 1,000,000")
    private BigDecimal proposedLoanAmount;

    @Min(value = 1, message = "proposedLoanTenorMonths must be >= 1")
    private Integer proposedLoanTenorMonths;

    @DecimalMin(value = "0.01", message = "proposedInterestRate must be > 0")
    private BigDecimal proposedInterestRate;

    @Size(max = 500)
    private String reason;
}
