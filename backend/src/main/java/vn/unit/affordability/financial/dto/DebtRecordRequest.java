package vn.unit.affordability.financial.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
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
public class DebtRecordRequest {

    @NotBlank(message = "lenderName is required")
    @Size(max = 255)
    private String lenderName;

    @NotBlank(message = "debtType is required")
    @Size(max = 32)
    private String debtType;

    @DecimalMin(value = "0.00", message = "principalAmount must be >= 0")
    private BigDecimal principalAmount;

    @NotNull(message = "outstandingBalance is required")
    @DecimalMin(value = "0.00", message = "outstandingBalance must be >= 0")
    private BigDecimal outstandingBalance;

    @DecimalMin(value = "0.00", message = "interestRate must be >= 0")
    private BigDecimal interestRate;

    @NotNull(message = "monthlyPayment is required")
    @DecimalMin(value = "0.00", message = "monthlyPayment must be >= 0")
    private BigDecimal monthlyPayment;

    @NotNull(message = "remainingMonths is required")
    @Min(value = 0, message = "remainingMonths must be >= 0")
    private Integer remainingMonths;

    @Size(max = 24)
    private String status;

    @Size(max = 128)
    private String idempotencyKey;

    private Long expectedDossierVersion;

    @NotBlank(message = "reason is required")
    @Size(max = 500)
    private String reason;
}
