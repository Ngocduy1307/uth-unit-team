package vn.unit.affordability.shared.security.dto;

import jakarta.validation.constraints.Email;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UpdateAdminUserRequest {

    private String fullName;

    @Email(message = "email must be valid")
    private String email;

    private String role;

    private String password;
}
