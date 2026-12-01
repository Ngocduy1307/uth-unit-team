const API_BASE_URL = "http://loacalhost:8080/api/v1";

export async function apiRequest(endpoint, options = {}){
    const response = await fetch(`${API_BASE_URL}${endpoint}`,{
        ...options,
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            ...options.headers
        }

    });
    if (!response.ok){
        throw new Error(`HTTP Error: ${response.status}`);
    }
     const result = await response.json();

     if (result.success == false){
        throw new Error(result.message || "API request failed");
     }
     return result.data ?? result;
    }